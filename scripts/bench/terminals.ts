/** macOS desktop benchmark. See docs/terminals.md before using --visual.
 * bun scripts/bench/terminals.ts --terminals=latty,ghostty --out=/tmp/terminals.json
 */
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { arch, release } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { digest, driver } from './terminals/builds.ts';
import { checkedMeasurements, headline, resumeTrials, summarize } from './terminals/metrics.ts';
import { binary, order, PROBE, program, ROOT } from './terminals/programs.ts';
import { trial } from './terminals/trial.ts';

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    apps: { type: 'string', default: '/Applications' },
    terminals: { type: 'string', default: 'latty,ghostty,alacritty,wezterm,rio' },
    out: { type: 'string' },
    rounds: { type: 'string', default: '1' },
    quick: { type: 'boolean' },
    steady: { type: 'boolean' },
    resources: { type: 'boolean' },
    resume: { type: 'boolean' },
    visual: { type: 'boolean' },
    'visual-only': { type: 'boolean' },
    cols: { type: 'string', default: '93' },
    rows: { type: 'string', default: '23' },
  },
  strict: true,
});
if (process.platform !== 'darwin')
  throw new Error('This driver uses macOS application bundles and process counters');
if (!values.out) throw new Error('Pass --out=<new file.json> for raw samples');
const out = resolve(values.out);
if (!values.resume && existsSync(out)) throw new Error('Choose a new report filename');
const cols = Number(values.cols),
  rows = Number(values.rows),
  rounds = Number(values.rounds);
if (
  !Number.isInteger(rounds) ||
  rounds < 1 ||
  rounds > 24 ||
  !Number.isInteger(cols) ||
  !Number.isInteger(rows) ||
  cols < 80 ||
  cols > 512 ||
  rows < 16 ||
  rows > 160
)
  throw new Error('Expected 1-24 rounds and an 80×16 to 512×160 grid');
if (!existsSync(PROBE))
  throw new Error('Run cargo build --locked --release --example terminal_probe');
const names = values.terminals.split(',').map(program);
if (new Set(names).size !== names.length) throw new Error('Specify each terminal once');
const binaries = new Map(names.map((name) => [name, binary(name, resolve(values.apps))]));
if (values.steady && (values.quick || !(values.visual || values['visual-only'])))
  throw new Error('--steady needs --visual or --visual-only with full samples');
const mode = [
  values.steady ? 'steady load120' : '',
  values.resources ? 'resources' : '',
  values.quick ? 'quick' : '',
  values['visual-only'] ? '' : 'parser',
  values.visual || values['visual-only'] ? 'visual' : '',
]
  .filter(Boolean)
  .join(' ');
let meter: string | undefined;
const counterSource = join(import.meta.dir, 'terminals/usage.c');
if (values.resources) {
  meter = join(ROOT, 'target/release/latty-process-usage');
  const built = Bun.spawnSync(
    ['/usr/bin/xcrun', 'clang', '-O2', '-Wall', '-Wextra', '-Werror', counterSource, '-o', meter],
    { stderr: 'inherit' },
  );
  if (!built.success) throw new Error('Cannot build the macOS resource sampler');
}
let observer: string | undefined;
if (mode.includes('visual')) {
  observer = join(ROOT, 'target/release/latty-window-observer');
  const built = Bun.spawnSync(
    [
      '/usr/bin/xcrun',
      'swiftc',
      '-O',
      '-parse-as-library',
      '-target',
      `${arch() === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos14.0`,
      join(import.meta.dir, 'terminals/observe.swift'),
      '-o',
      observer,
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if (!built.success) throw new Error('Cannot build the window observer');
}
const stamp = () => new Date().toISOString();
const builds: Record<string, unknown> = {};
for (const { name, exe, latty, version, bounds } of binaries.values()) {
  builds[name] = {
    version,
    executable: await digest(exe),
    ...(bounds ? { bounds } : {}),
    ...(latty
      ? {
          engine: await digest(latty.engine),
          host: await digest(latty.host),
          ...(latty.entry
            ? { entry: await digest(latty.entry), driver: await driver(latty.entry) }
            : { compiled: true }),
        }
      : {}),
  };
}
const systemInfo = (args: string[]) => Bun.spawnSync(args).stdout.toString().trim();
const trials: unknown[] = [];
const report = {
  protocol: 1,
  start: stamp(),
  system: `macOS ${systemInfo(['/usr/bin/sw_vers', '-productVersion'])}`,
  kernel: release(),
  cpu: systemInfo(['/usr/sbin/sysctl', '-n', 'machdep.cpu.brand_string']),
  memoryBytes: Number(systemInfo(['/usr/sbin/sysctl', '-n', 'hw.memsize'])),
  builds,
  probe: await digest(PROBE),
  ...(meter ? { counterSource: await digest(counterSource) } : {}),
  ...(observer
    ? { observerSource: await digest(join(import.meta.dir, 'terminals/observe.swift')) }
    : {}),
  arch: arch(),
  mode,
  cols,
  rows,
  rounds,
  names,
  trials,
};
function save(data: object) {
  const temp = `${out}.part-${process.pid}`;
  writeFileSync(temp, JSON.stringify(data), { flag: 'wx' });
  renameSync(temp, out);
}
mkdirSync(dirname(out), { recursive: true });
if (values.resume) {
  const previous = resumeTrials(await Bun.file(out).json(), report);
  trials.push(...previous.trials);
  report.start = previous.start;
  console.log('Resuming after', trials.length, 'completed trials');
} else {
  writeFileSync(out, JSON.stringify(report), { flag: 'wx' });
}
let index = 0;
for (let i = 0; i < rounds; i++) {
  for (const name of order(names, i)) {
    if (index++ < trials.length) continue;
    const target = binaries.get(name);
    if (!target) throw new Error(`No executable for ${name}`);
    console.log('Round', i + 1, 'of', rounds, name, target.version);
    const trialData = await trial(target, { mode, observer, meter, cols, rows });
    const row = { round: i + 1, ...trialData };
    try {
      checkedMeasurements(row, report);
    } catch (error) {
      // Keep the failed measurement separate. Never replace a completed
      // trial or silently discard an out-of-order window update.
      const file = `${out}.rejected-${i + 1}-${name}-${Date.now()}.json`;
      writeFileSync(file, JSON.stringify({ error: String(error), trial: row }), { flag: 'wx' });
      console.error('Saved unscored trial', file);
      throw error;
    }
    trials.push(row);
    save(report);
    console.log('First cursor reply in', trialData.readyMs, 'ms', trialData.processes.join(', '));
  }
}
const final = { ...report, finish: stamp() };
const metrics = summarize(final);
save(final);
console.table(
  Object.entries(metrics).map(([terminal, fields]) => ({
    terminal,
    ...Object.fromEntries(
      Object.entries(fields)
        .filter(([key]) =>
          [
            'readyMs',
            'plainMiBs',
            'logsMiBs',
            'tuiMiBs',
            'keysMs',
            'busyMs',
            'screenSeen',
            'fastSeen',
            'screenWithin',
            'fastWithin',
            'steadyCpuPerSecond',
            'load120CpuPerSecond',
            'load120MiB',
            'load120FootprintMiB',
            'restMiB',
          ].includes(key),
        )
        .map(([k, v]) => [k, Number(headline(k, v, values.quick ? 24 : 120).value.toFixed(2))]),
    ),
  })),
);
console.log('Saved', out);
