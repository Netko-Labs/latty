/** Split each posted key, wheel notch and drag at the moment the program reads it.
 * bun scripts/bench/terminals/input-timing.ts report.ndjson */
import { readReport } from './archive.ts';
import { indexOfTimes } from './markers.ts';
import { median, p95 } from './metrics.ts';
import { order } from './programs.ts';
import { numbers, object, positive } from './validate.ts';

export const INPUTS = 24;
export const PHASES = [
  'keys-rest',
  'keys-120',
  'lone-rest',
  'lone-120',
  'wheel-rest',
  'wheel-120',
  'drag-rest',
  'drag-120',
] as const;
export type Phase = (typeof PHASES)[number];
export type Timing = { toProgram: number[]; toScreen: number[]; total: number[] };
export type Launch = Partial<Record<Phase, Timing>>;

export const inputMode = (round: number, phases: readonly Phase[] = PHASES) =>
  `input ${order([...phases], round).join(',')}`;

export function inputPlan(mode: string): Phase[] | undefined {
  if (!mode.startsWith('input ')) return undefined;
  return parsePhases(mode.slice(6));
}

export function parsePhases(list: string): Phase[] {
  const phases = list.split(',').map((name) => {
    const phase = PHASES.find((known) => known === name);
    if (!phase) throw new Error(`Unknown input phase ${name}`);
    return phase;
  });
  if (new Set(phases).size !== phases.length) throw new Error('Expected each input phase once');
  return phases;
}

export function inputLaunch(raw: unknown): Launch {
  const trial = object(raw);
  const plan = inputPlan(String(trial.mode));
  const display = object(trial.display);
  if (!plan || trial.count !== INPUTS) throw new Error('Expected an input trial');
  if (display.inactiveFrames !== 0)
    throw new Error('The terminal was not in front for every displayed marker');
  const ms = positive(display.ratio) / 1e6;
  const limit = plan.length * (INPUTS + 1);
  const shown = indexOfTimes(display.events, 3, limit);
  const posted = indexOfTimes(display.keys, 2, limit);
  if (posted.size !== plan.length * INPUTS) throw new Error('Missing input events');
  const launch: Launch = {};
  for (const [group, phase] of plan.entries()) {
    const data = object(object(object(trial.cases)[phase]).data);
    const first = group * (INPUTS + 1) + 1;
    if (data.first !== first) throw new Error('Unexpected marker range');
    const received = numbers(data.received, INPUTS);
    const starts = Array.isArray(data.backgroundStarts) ? data.backgroundStarts.length : 0;
    checkLoad(phase, numbers(data.backgroundStarts, starts), ms);
    const timing: Timing = { toProgram: [], toScreen: [], total: [] };
    for (const [i, read] of received.entries()) {
      const left = posted.get(first + i);
      const seen = shown.get(first + i);
      if (!left || !seen || left > read || read > seen)
        throw new Error('Missing input acknowledgment or inconsistent presentation time');
      // Every phase opens with a pause, so its first input is always a lone one.
      if (i === 0) continue;
      timing.toProgram.push(ms * (read - left));
      timing.toScreen.push(ms * (seen - read));
      timing.total.push(ms * (seen - left));
    }
    launch[phase] = timing;
  }
  return launch;
}

/** A stream has to hold its rate, and a phase at rest must write nothing. */
function checkLoad(phase: Phase, starts: number[], ms: number) {
  if (phase.endsWith('-rest')) {
    if (starts.length) throw new Error('Output during a phase at rest');
    return;
  }
  const span = ms * (positive(starts.at(-1)) - positive(starts[0]));
  const hz = (1000 * (starts.length - 1)) / span;
  if (Math.abs(hz - 120) > 3) throw new Error(`Output ran at ${hz.toFixed(1)} Hz, expected 120`);
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** Two-sided 95% point of Student's t, by its series in 1/df. */
export function student(df: number): number {
  const z = 1.959964;
  return (
    z +
    (z ** 3 + z) / (4 * df) +
    (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2) +
    (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3)
  );
}

export type Contrast = { mean: number; low: number; high: number; positive: number; n: number };

export function contrast(values: number[]): Contrast {
  const n = values.length;
  if (n < 2) throw new Error('A comparison needs at least two launches');
  const centre = mean(values);
  const spread = Math.sqrt(values.reduce((sum, v) => sum + (v - centre) ** 2, 0) / (n - 1));
  const half = (student(n - 1) * spread) / Math.sqrt(n);
  return {
    mean: centre,
    low: centre - half,
    high: centre + half,
    positive: values.filter((v) => v > 0).length,
    n,
  };
}

/** The mean of one part of a phase, which the launch has to include. */
function average(launch: Launch | undefined, phase: Phase, part: keyof Timing) {
  const timing = launch?.[phase];
  if (!timing) throw new Error(`No ${phase} phase to compare`);
  return mean(timing[part]);
}

/** What output adds beyond its effect on quick keys, one value per launch. */
export function penalties(launches: Launch[], part: keyof Timing) {
  const added = (launch: Launch, kind: 'keys' | 'lone' | 'wheel' | 'drag') =>
    average(launch, `${kind}-120`, part) - average(launch, `${kind}-rest`, part);
  const beyond = (kind: 'lone' | 'wheel' | 'drag') =>
    contrast(launches.map((launch) => added(launch, kind) - added(launch, 'keys')));
  return { lone: beyond('lone'), wheel: beyond('wheel'), drag: beyond('drag') };
}

/** `after` minus `before` for launches of the same round. */
export function paired(before: Launch[], after: Launch[], phase: Phase, part: keyof Timing) {
  if (before.length !== after.length) throw new Error('Unpaired launches');
  return contrast(
    after.map((launch, i) => average(launch, phase, part) - average(before[i], phase, part)),
  );
}

const PARTS = ['toProgram', 'toScreen', 'total'] as const;
const show = ({ mean, low, high, positive, n }: Contrast) => ({
  ms: mean.toFixed(2),
  interval: `${low.toFixed(2)} to ${high.toFixed(2)}`,
  slower: `${positive}/${n}`,
});

if (import.meta.main) {
  const builds = new Map<string, Launch[]>();
  if (!Bun.argv[2]) throw new Error('Pass one or more input reports');
  for (const file of Bun.argv.slice(2)) {
    const { trials } = object(await readReport(file));
    for (const trial of Array.isArray(trials) ? trials : []) {
      const name = String(object(trial).program);
      builds.set(name, [...(builds.get(name) ?? []), inputLaunch(trial)]);
    }
  }
  const all = [...builds.values()].flat();
  const phases = PHASES.filter((phase) => all.every((launch) => launch[phase]));
  for (const [name, launches] of builds) {
    console.log(`\n${name}, ${launches.length} launches, median / p95 ms`);
    console.table(
      phases.map((phase) => ({
        phase,
        ...Object.fromEntries(
          PARTS.map((part) => {
            const values = launches.flatMap((launch) => launch[phase]?.[part] ?? []);
            return [part, `${median(values).toFixed(1)} / ${p95(values).toFixed(1)}`];
          }),
        ),
      })),
    );
    if (launches.length < 2 || phases.length < PHASES.length) continue;
    console.log('Added by 120 Hz output, beyond what it adds to quick keys');
    console.table(
      PARTS.flatMap((part) =>
        Object.entries(penalties(launches, part)).map(([input, value]) => ({
          input,
          part,
          ...show(value),
        })),
      ),
    );
  }
  const [before, after] = [builds.get('base'), builds.get('aot')];
  if (before && after && before.length > 1) {
    console.log('\naot minus base');
    console.table(
      phases.flatMap((phase) =>
        PARTS.map((part) => ({ phase, part, ...show(paired(before, after, phase, part)) })),
      ),
    );
  }
}
