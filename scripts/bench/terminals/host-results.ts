/** Recompute host-only figures from complete host.ts trials, one JSON per line.
 * Preserve missing IDs in both the delivered rate and the deadline fractions. */
import { median, p95 } from './metrics.ts';
import { delivered, rate, twoFramesMs, writes } from './playback.ts';
import { resourceSeries } from './usage.ts';
import { numbers, object, positive } from './validate.ts';

const seconds = writes / rate;
function schedule(raw: unknown, ratio: number) {
  const { origin, starts, missed } = object(raw);
  const times = numbers(starts, writes);
  const tick = 1e9 / (rate * ratio);
  const late: number[] = [];
  let previous = positive(origin);
  const first = previous;
  for (const [i, time] of times.entries()) {
    const due = first + Math.round((i + 1) * tick);
    if (!Number.isSafeInteger(time) || time <= previous || time < due)
      throw new Error('Invalid host write schedule');
    if (time - due >= tick) late.push(i);
    previous = time;
  }
  if (!Bun.deepEquals(late, missed)) throw new Error('Inconsistent late write count');
  return { times, missed: late.length };
}

function measurement(sample: unknown) {
  const row = object(sample);
  if (row.writes !== writes || row.rate !== rate) throw new Error('Unexpected playback duration');
  const ratio = positive(object(row.display).ratio);
  const visual = schedule(row.visual, ratio);
  const cpu = schedule(row.cpu, ratio);
  if ((cpu.times[0] ?? 0) <= (visual.times.at(-1) ?? 0))
    throw new Error('Counter and observer runs overlap');
  const trace = delivered(row.display, visual.times);
  const seen = trace.filter((v) => v !== null);
  const stats = object(row.stats);
  resourceSeries({ load120: { stats } }, ['gui']);
  const cpuMs = positive(stats.cpuMs) / seconds;
  const within = seen.filter((delay) => delay <= twoFramesMs).length;
  // Older archives multiplied delays by 60, which can round an exact
  // tie up. Validate the archived summary using its original arithmetic
  // and always report the inclusive count from the raw clock readings.
  const recorded =
    row.deadlineMs === undefined ? seen.filter((delay) => delay * 60 <= 1000).length : within;
  if (
    (row.deadlineMs !== undefined && row.deadlineMs !== twoFramesMs) ||
    row.visible !== seen.length ||
    row.withinTwoFrames !== recorded ||
    row.medianMs !== median(seen) ||
    row.p95Ms !== p95(seen) ||
    Math.abs(positive(row.cpuMsPerSecond) - cpuMs) > 1e-6 ||
    positive(stats.elapsedMs) < seconds * 1000
  )
    throw new Error('Host summary disagrees with raw samples');
  return {
    seen,
    within,
    late: visual.missed + cpu.missed,
    cpuMs,
    instructions: positive(numbers(stats.instructionsByProcess, 1)[0]) / seconds,
    cycles: positive(numbers(stats.cyclesByProcess, 1, true)[0], true) / seconds,
    rss: positive(stats.rssMiB),
    footprint: positive(numbers(stats.footprintByProcessMiB, 1)[0]),
  };
}

export function playbackResults(samples: unknown[]) {
  if (!samples.length) throw new Error('No host playback samples');
  const runs = new Map<string, ReturnType<typeof measurement>[]>();
  let settings: unknown;
  let previous = 0;
  for (const sample of samples) {
    const { sources, system, cpuModel, bun, start } = object(sample);
    const { binary, recording, observer, counter } = object(sources);
    if (
      typeof binary !== 'string' ||
      ![binary, recording, observer, counter].every(
        (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v),
      )
    )
      throw new Error('Expected SHA-256 for playback inputs');
    const current = { recording, observer, counter, system, cpuModel, bun };
    settings ??= current;
    if (!Bun.deepEquals(settings, current)) throw new Error('Playback inputs changed');
    const stamp = typeof start === 'string' ? Date.parse(start) : Number.NaN;
    if (!(stamp > previous)) throw new Error('Repeated or out-of-order launch');
    previous = stamp;
    const launches = runs.get(binary) ?? [];
    launches.push(measurement(sample));
    runs.set(binary, launches);
  }
  return Array.from(runs, ([binary, group]) => {
    const seen = group.flatMap((run) => run.seen);
    const sent = group.length * writes;
    const within = group.reduce((n, run) => n + run.within, 0);
    return {
      binary,
      launches: group.length,
      sent,
      visible: seen.length,
      visibleHz: (seen.length * rate) / sent,
      withinTwoFrames: within,
      withinPct: (100 * within) / sent,
      medianMs: median(seen),
      p95Ms: p95(seen),
      lateWritesAcrossBothPasses: group.reduce((n, run) => n + run.late, 0),
      cpuMsPerSecond: median(group.map((run) => run.cpuMs)),
      instructionsPerSecond: median(group.map((run) => run.instructions)),
      cyclesPerSecond: median(group.map((run) => run.cycles)),
      rssMiB: median(group.map((run) => run.rss)),
      footprintMiB: median(group.map((run) => run.footprint)),
    };
  });
}

if (import.meta.main) {
  const path = Bun.argv[2];
  if (!path) throw new Error('Pass a host playback NDJSON file');
  const samples = (await Bun.file(path).text())
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
  console.log(JSON.stringify(playbackResults(samples), null, 2));
}
