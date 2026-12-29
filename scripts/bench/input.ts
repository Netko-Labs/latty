/** Time keys, wheel notches and drags at rest and during 120 Hz output, or with --test=stream
 * count the updates that scrolling and dragging cost such output. macOS only.
 * Each launch opens a window that must stay in front. See docs/terminals.md.
 * bun scripts/bench/input.ts --rounds=6 --out=/tmp/input.ndjson
 */
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { release } from 'node:os';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { digest } from './terminals/builds.ts';
import { inputLaunch, inputMode, PHASES, parsePhases } from './terminals/input-timing.ts';
import {
  buildMeter,
  buildObserver,
  counterSource,
  observerSource,
  posterSources,
} from './terminals/instruments.ts';
import { binary, order, PROBE, program } from './terminals/programs.ts';
import { parseStreams, STREAMS, streamLaunch, streamMode } from './terminals/stream-timing.ts';
import { trial } from './terminals/trial.ts';
import { object } from './terminals/validate.ts';

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    builds: { type: 'string', default: 'aot' },
    test: { type: 'string', default: 'input' },
    phases: { type: 'string' },
    rounds: { type: 'string', default: String(PHASES.length) },
    cols: { type: 'string', default: '93' },
    rows: { type: 'string', default: '23' },
    out: { type: 'string' },
    resume: { type: 'boolean' },
  },
  strict: true,
});
if (process.platform !== 'darwin') throw new Error('The window observer needs macOS');
if (!values.out) throw new Error('Pass --out=<file.ndjson> for raw samples');
if (!existsSync(PROBE))
  throw new Error('Run cargo build --locked --release --example terminal_probe');
const out = resolve(values.out);
const [rounds, cols, rows] = [Number(values.rounds), Number(values.cols), Number(values.rows)];
if (![rounds, cols, rows].every((n) => Number.isInteger(n) && n > 0) || rounds > 24)
  throw new Error('Expected 1-24 rounds and a grid of whole cells');
if (values.test !== 'input' && values.test !== 'stream')
  throw new Error('Expected --test=input or --test=stream');
const isStream = values.test === 'stream';
const list = values.phases ?? (isStream ? STREAMS : PHASES).join(',');
const phases = isStream ? parseStreams(list) : parsePhases(list);
const modeOf = (round: number) =>
  isStream ? streamMode(round, parseStreams(list)) : inputMode(round, parsePhases(list));
const names = values.builds.split(',').map(program);
if (names.some((name) => name !== 'aot' && name !== 'base'))
  throw new Error('Compare compiled Latty builds only, aot or base');
const targets = names.map((name) => binary(name, '/Applications'));
const builds: Record<string, unknown> = {};
for (const { name, exe, latty, bounds } of targets) {
  if (!latty || latty.entry) throw new Error('Set LATTY_BASE_AOT for the base build');
  builds[name] = {
    driver: await digest(exe),
    engine: await digest(latty.engine),
    host: await digest(latty.host),
    ...(bounds ? { bounds } : {}),
  };
}
const header = JSON.stringify({
  test: values.test,
  kernel: release(),
  cols,
  rows,
  rounds,
  phases,
  names,
  builds,
  probe: await digest(PROBE),
  observer: await digest(observerSource),
  posters: await Promise.all(posterSources.map(digest)),
  ...(isStream ? { meter: await digest(counterSource) } : {}),
});

let done = 0;
if (existsSync(out)) {
  const [previous, ...trials] = (await Bun.file(out).text()).trimEnd().split('\n');
  if (!values.resume || previous !== header)
    throw new Error('Choose a new report, or --resume one with the same setup');
  done = trials.length;
  console.log('Resuming after', done, 'launches');
} else {
  mkdirSync(dirname(out), { recursive: true });
  appendFileSync(out, `${header}\n`, { flag: 'wx' });
}

const observer = buildObserver();
const meter = isStream ? buildMeter() : undefined;
const schedule = Array.from({ length: rounds }, (_, round) =>
  order(targets, round).map((target) => ({ round, target })),
).flat();
for (const { round, target } of schedule.slice(done)) {
  const mode = modeOf(round);
  const result = await trial(target, { mode, observer, meter, cols, rows });
  const row = { round: round + 1, mode, ...result };
  // A rejected launch stays out of the report, and --resume repeats it.
  (isStream ? streamLaunch : inputLaunch)(object(row));
  appendFileSync(out, `${JSON.stringify(row)}\n`);
  console.log('Launch', ++done, 'of', schedule.length, target.name);
}
console.log('Saved', out);
