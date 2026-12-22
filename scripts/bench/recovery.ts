/** Measure repeated output in a single foreground window. No screenshots or injected keys. */
import { writeFileSync } from 'node:fs';
import { arch, release } from 'node:os';
import { parseArchive } from './terminals/archive.ts';
import { digest, driver } from './terminals/builds.ts';
import {
  buildMeter,
  buildObserver,
  counterSource,
  observerSource,
} from './terminals/instruments.ts';
import { binary, PROBE } from './terminals/programs.ts';
import { recoveryPhases, trial } from './terminals/trial.ts';
import { resourceSeries } from './terminals/usage.ts';
import { object, positive } from './terminals/validate.ts';

export function parseRecovery(text: string) {
  const report = object(parseArchive(text));
  if (report.mode !== 'recovery' || !Array.isArray(report.trials) || report.trials.length !== 2)
    throw new Error('Expected two recovery runs');
  const [compiled, original] = report.trials.map(object);
  if (compiled?.program !== 'aot' || original?.program !== 'prior')
    throw new Error('Expected the compiled build followed by the original');
  return { compiled, original };
}

// Every sample is from one PTY and one unchanged process group. Do not
// pool its successive bursts as independent launches in the desktop report.
export function recoveryRows(raw: unknown) {
  const report = object(raw);
  if (!((report.cols === 172 && report.rows === 43) || (report.cols === 93 && report.rows === 23)))
    throw new Error('Unexpected recovery grid');
  const cases = object(report.cases);
  const phases = recoveryPhases();
  if (!Bun.deepEquals(Object.keys(cases), phases))
    throw new Error('Incomplete or reordered recovery run');
  const processes = report.processes;
  if (
    !Array.isArray(processes) ||
    !Bun.deepEquals(processes.toSorted(), ['driver', 'engine', 'gui'])
  )
    throw new Error('Expected a driver, engine and host');
  const readings = resourceSeries(cases, processes);
  let burst = 0;
  let rest = 0;
  let bytes: number | undefined;
  return phases.map((key) => {
    const phase = key.split('-')[1];
    const step = object(cases[key]);
    const data = object(step.data);
    const stats = object(step.stats);
    const seconds = positive(stats.elapsedMs) / 1000;
    const expected = phase === 'idle' ? 2 : phase === 'rest' ? 5 : 10;
    if (seconds < expected - 0.05 || seconds > expected + 0.5)
      throw new Error('Unexpected phase length');
    if (phase === 'load120') {
      burst++;
      rest = 0;
      bytes ??= positive(data.bytes);
      const duration = positive(data.ns);
      if (
        duration < 9.95e9 ||
        duration > 10.5e9 ||
        data.hz !== 120 ||
        data.count !== 1200 ||
        data.bytes !== bytes
      )
        throw new Error('Incomplete 120 Hz burst');
    } else {
      if (Object.keys(data).length) throw new Error('Unexpected idle output');
      if (phase === 'rest') rest += 5;
    }
    return {
      burst,
      quietSeconds: rest,
      cpuMsPerSecond: positive(stats.cpuMs, true) / (phase === 'load120' ? 10 : seconds),
      rssMiB: positive(stats.rssMiB),
      footprintMiB: positive(readings[`${key}FootprintMiB`]?.[0]),
    };
  });
}

async function capture() {
  const [name, out] = Bun.argv.slice(2);
  if (
    process.platform !== 'darwin' ||
    !out ||
    (name !== 'aot' && name !== 'prior' && name !== 'latty' && name !== 'base')
  )
    throw new Error(
      'On macOS run bun scripts/bench/recovery.ts <aot|latty|prior|base> <new-file.json>',
    );
  if (await Bun.file(out).exists()) throw new Error('Choose a fresh output path');
  const wide = process.env.LATTY_BENCH_SIZE;
  if (wide && wide !== '1386x840') throw new Error('Use the default size or 1386x840');
  const target = binary(name, '');
  const app = target.latty;
  if (!app) throw new Error('Expected a Latty build');
  const cols = wide ? 172 : 93;
  const rows = wide ? 43 : 23;
  const meter = buildMeter();
  const observer = buildObserver();
  const build = {
    version: target.version,
    executable: await digest(target.exe),
    engine: await digest(app.engine),
    host: await digest(app.host),
    ...(app.entry ? { driver: await driver(app.entry) } : { compiled: true }),
  };
  const info = (...cmd: string[]) => Bun.spawnSync(cmd).stdout.toString().trim();
  const run = {
    system: info('/usr/bin/sw_vers', '-productVersion'),
    kernel: release(),
    arch: arch(),
    cpu: info('/usr/sbin/sysctl', '-n', 'machdep.cpu.brand_string'),
    memoryBytes: Number(info('/usr/sbin/sysctl', '-n', 'hw.memsize')),
    build,
    probe: await digest(PROBE),
    counterSource: await digest(counterSource),
    observerSource: await digest(observerSource),
    start: new Date().toISOString(),
  };
  const data = await trial(target, { mode: 'recovery', cols, rows, meter, observer });
  const report = { ...run, ...data, finish: new Date().toISOString() };
  writeFileSync(out, `${JSON.stringify(report)}\n`, { flag: 'wx' });
  console.log('Saved', out);
  return report;
}

if (import.meta.main) {
  const path = Bun.argv[2] === '--check' ? Bun.argv[3] : undefined;
  if (path?.endsWith('.ndjson')) {
    const { compiled, original } = parseRecovery(await Bun.file(path).text());
    for (const report of [compiled, original]) {
      console.log(report.version);
      console.table(recoveryRows(report));
    }
  } else {
    console.table(recoveryRows(path ? await Bun.file(path).json() : await capture()));
  }
}
