/** Count the updates that scrolling or dragging costs a 120 Hz stream.
 * bun scripts/bench/terminals/stream-timing.ts report.ndjson */
import { readReport } from './archive.ts';
import { type Contrast, contrast } from './input-timing.ts';
import { indexOfTimes } from './markers.ts';
import { order } from './programs.ts';
import { numbers, object, positive } from './validate.ts';

/** Both are fixed in the probe's stream.rs. */
export const STREAM_FRAMES = 540;
const HZ = 120;
/** Events start about 100 ms after a phase's first marker and stop 10 markers before its last. */
const [LEAD, TAIL] = [60, 12];
/** Longer than one missed refresh of a 120 Hz display. */
const STALL_MS = 20;

export const STREAMS = ['still', 'scroll', 'drag'] as const;
export type Stream = (typeof STREAMS)[number];
const METRICS = ['missed', 'stalls', 'delay', 'appCpu', 'hostCpu', 'hostInstructions'] as const;
export type Metric = (typeof METRICS)[number];
/** Percent missed, stalls and milliseconds of CPU per second, mean delay in ms, M instructions/s. */
export type Flow = Record<Metric, number>;
export type StreamLaunch = Partial<Record<Stream, Flow>>;

export function parseStreams(list: string): Stream[] {
  const phases = list.split(',').map((name) => {
    const phase = STREAMS.find((known) => known === name);
    if (!phase) throw new Error(`Unknown stream phase ${name}`);
    return phase;
  });
  if (new Set(phases).size !== phases.length) throw new Error('Expected each stream phase once');
  return phases;
}

export const streamMode = (round: number, phases: readonly Stream[] = STREAMS) =>
  `stream ${order([...phases], round).join(',')}`;

export const streamPlan = (mode: string) =>
  mode.startsWith('stream ') ? parseStreams(mode.slice(7)) : undefined;

export function streamLaunch(raw: unknown): StreamLaunch {
  const trial = object(raw);
  const plan = streamPlan(String(trial.mode));
  const display = object(trial.display);
  if (!plan || trial.frames !== STREAM_FRAMES) throw new Error('Expected a stream trial');
  if (display.inactiveFrames !== 0)
    throw new Error('The terminal was not in front for every displayed marker');
  const ms = positive(display.ratio) / 1e6;
  const shown = indexOfTimes(display.events, 3, plan.length * STREAM_FRAMES);
  if (!Array.isArray(display.keys)) throw new Error('Missing posted events');
  const posts = display.keys.map((post) => positive(numbers(post, 2, true)[1]));
  const { processes } = trial;
  const host = Array.isArray(processes) ? processes.indexOf('gui') : -1;
  const launch: StreamLaunch = {};
  for (const [group, phase] of plan.entries()) {
    const { data, stats } = object(object(trial.cases)[phase]);
    const { first, starts: raw, wheel, drag } = object(data);
    if (first !== group * STREAM_FRAMES) throw new Error('Unexpected marker range');
    const starts = numbers(raw, STREAM_FRAMES);
    const [from = 0, to = 0] = [starts[LEAD], starts[STREAM_FRAMES - TAIL]];
    checkRate(starts, ms);
    checkEvents(phase, posts.filter((at) => at >= from && at < to).length, ms * (to - from), {
      wheel: positive(wheel, true),
      drag: positive(drag, true),
    });
    launch[phase] = { ...screen(starts, shown, first, ms), ...cpu(object(stats), host) };
  }
  return launch;
}

function screen(starts: number[], shown: Map<number, number>, first: number, ms: number) {
  const delays: number[] = [];
  const gaps: number[] = [];
  let last: number | undefined;
  for (let i = LEAD; i < STREAM_FRAMES - TAIL; i++) {
    const seen = shown.get(first + i);
    if (seen === undefined) continue;
    const delay = ms * (seen - positive(starts[i]));
    if (delay < 0) throw new Error('A marker was shown before it was written');
    delays.push(delay);
    if (last !== undefined) gaps.push(ms * (seen - last));
    last = seen;
  }
  if (!delays.length) throw new Error('No visible updates');
  const writes = STREAM_FRAMES - TAIL - LEAD;
  return {
    missed: 100 * (1 - delays.length / writes),
    stalls: (gaps.filter((gap) => gap > STALL_MS).length * HZ) / writes,
    delay: sum(delays) / delays.length,
  };
}

function cpu(stats: Record<string, unknown>, host: number) {
  const seconds = positive(stats.elapsedMs) / 1000;
  const at = (list: unknown) => positive(Array.isArray(list) ? list[host] : undefined) / seconds;
  return {
    appCpu: positive(stats.cpuMs) / seconds,
    hostCpu: at(stats.byProcess),
    hostInstructions: at(stats.instructionsByProcess) / 1e6,
  };
}

function checkRate(starts: number[], ms: number) {
  const hz = (1000 * (starts.length - 1)) / (ms * (positive(starts.at(-1)) - positive(starts[0])));
  if (Math.abs(hz - HZ) > 1) throw new Error(`Output ran at ${hz.toFixed(1)} Hz, expected ${HZ}`);
}

/** The events have to keep coming, and the program has to receive that kind alone. */
function checkEvents(
  phase: Stream,
  posts: number,
  ms: number,
  reports: { wheel: number; drag: number },
) {
  const rate = (1000 * posts) / ms;
  const isRight =
    phase === 'still'
      ? posts === 0 && reports.wheel + reports.drag === 0
      : rate > 90 &&
        (phase === 'scroll'
          ? reports.wheel > 0 && reports.drag === 0
          : reports.drag > 0 && reports.wheel === 0);
  if (!isRight)
    throw new Error(
      `Wrong events during ${phase}, ${rate.toFixed(0)} posts/s, ${JSON.stringify(reports)}`,
    );
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function value(launch: StreamLaunch | undefined, phase: Stream, metric: Metric) {
  const flow = launch?.[phase];
  if (!flow) throw new Error(`No ${phase} phase to compare`);
  return flow[metric];
}

/** `after` minus `before` for launches of the same round. */
export function pairedStreams(
  before: StreamLaunch[],
  after: StreamLaunch[],
  phase: Stream,
  metric: Metric,
): Contrast {
  if (before.length !== after.length) throw new Error('Unpaired launches');
  return contrast(
    after.map((launch, i) => value(launch, phase, metric) - value(before[i], phase, metric)),
  );
}

if (import.meta.main) {
  const builds = new Map<string, StreamLaunch[]>();
  if (!Bun.argv[2]) throw new Error('Pass one or more stream reports');
  for (const file of Bun.argv.slice(2)) {
    const { trials } = object(await readReport(file));
    for (const trial of Array.isArray(trials) ? trials : []) {
      const name = String(object(trial).program);
      builds.set(name, [...(builds.get(name) ?? []), streamLaunch(trial)]);
    }
  }
  const all = [...builds.values()].flat();
  const phases = STREAMS.filter((phase) => all.every((launch) => launch[phase]));
  for (const [name, launches] of builds) {
    console.log(`\n${name}, mean of ${launches.length} launches`);
    console.table(
      phases.map((phase) => ({
        phase,
        ...Object.fromEntries(
          METRICS.map((metric) => {
            const mean = sum(launches.map((l) => value(l, phase, metric))) / launches.length;
            return [metric, mean.toFixed(2)];
          }),
        ),
      })),
    );
  }
  const [before, after] = [builds.get('base'), builds.get('aot')];
  if (before && after && before.length > 1) {
    console.log('\naot minus base, 95% interval');
    console.table(
      phases.flatMap((phase) =>
        METRICS.map((metric) => {
          const { mean, low, high, positive, n } = pairedStreams(before, after, phase, metric);
          return {
            phase,
            metric,
            change: mean.toFixed(2),
            interval: `${low.toFixed(2)} to ${high.toFixed(2)}`,
            higher: `${positive}/${n}`,
          };
        }),
      ),
    );
  }
}
