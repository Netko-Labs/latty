/** Build the offline latency chart. Each curve uses only one terminal
 * in one experiment. All scheduled writes stay in the denominator. */
import { join } from 'node:path';
import { readReport } from './archive.ts';
import {
  binary,
  fingerprint,
  fixedWork,
  replaceMeasurements,
  requireMatch,
  shared,
} from './cohort.ts';
import { scheduledFrames, visualSeries } from './markers.ts';
import { median, p95, type Series, summarize } from './metrics.ts';
import { ROOT } from './programs.ts';
import { object, positive } from './validate.ts';

const folder = join(ROOT, 'docs/benchmarks');
export const page = join(folder, 'latency.html');
export const previousPage = join(folder, 'latency-2026-12-20.html');
const peers = ['aot', 'ghostty', 'alacritty', 'wezterm', 'rio'];
const phases = ['keys', 'busy', 'rows', 'screen', 'fast'] as const;
const groups = ['app', 'host', 'terminal', 'link'] as const;

export function archives(previous = false) {
  const day = previous ? '2026-12-20' : '2026-12-21';
  return (previous ? groups.slice(0, 3) : groups).flatMap((group) =>
    ['wide', 'small'].map((size) => join(folder, `latency-${group}-${size}-${day}.ndjson`)),
  );
}

// Twenty points per refresh. Use unrounded timings for deadline counts.
export function cumulative(delays: number[]) {
  const sorted = delays.toSorted((a, b) => a - b);
  let n = 0;
  return Array.from({ length: 121 }, (_, i) => {
    const deadline = (i * 1000) / 2400;
    while ((sorted[n] ?? Infinity) <= deadline) n++;
    return n;
  });
}

function curves(raw: unknown, field: boolean, both: boolean) {
  const { names, mode, trials, rounds } = object(raw);
  if (!Array.isArray(names) || !Array.isArray(trials)) throw new Error('Missing desktop trials');
  requireMatch(names.toSorted(), (field ? peers : ['base', 'aot']).toSorted(), 'programs');
  const expected = field ? 'steady load120 long-visual' : 'steady load120 resources long-visual';
  requireMatch(mode, both ? `${expected} busy-both` : expected, 'workload');
  requireMatch(object(object(trials[0]).display).hz, 120, 'display');
  const metrics = summarize(raw);
  const frames = scheduledFrames(expected);
  const launches = positive(rounds);
  return Object.fromEntries(
    names.map((name: string) => {
      const runs = trials.filter((t) => object(t).program === name);
      const samples = runs.map((t) => {
        requireMatch(object(t).version, binary(raw, name).version, 'program version');
        return visualSeries(t);
      });
      const metric = (label: string) => {
        const value = metrics[name]?.[label];
        if (!value || value.runs.length !== launches) throw new Error(`Missing ${label}`);
        return value;
      };
      // A count alone cannot distinguish steady output from a burst
      // after each key. Require a measured interval in every launch.
      metric('busyBackgroundIntervalMs');
      if (both) metric('busy120BackgroundIntervalMs');
      // Pool events for the whole experiment. A selected round instead
      // shows the one launch of each program in that round, in either order.
      function selection(batch: Series[], index?: number) {
        function cost(label: string) {
          const { median, runs } = metric(label);
          return index === undefined ? median : positive(runs[index], true);
        }
        const values = (key: string) => batch.flatMap((trial) => trial[key] ?? []);
        const work = both ? [...phases, 'busy120'] : phases;
        const results = work.map((phase) => {
          const label = `${phase}Ms`;
          const delays = values(label);
          if (index === undefined) requireMatch(delays.length, metric(label).n, label);
          const key = phase === 'keys' || phase === 'busy' || phase === 'busy120';
          const all = batch.length * (key ? 30 : phase === 'fast' ? frames * 1.5 : frames);
          const program = key ? median(values(`${phase}PtyMs`)) : undefined;
          const result = {
            all,
            shown: delays.length,
            p50: median(delays),
            p95: p95(delays),
            program,
            echo: both && key ? median(values(`${phase}EchoMs`)) : undefined,
            cdf: cumulative(delays),
          };
          return [phase, result] as const;
        });
        return {
          launches: batch.length,
          ...Object.fromEntries(results),
          steady: cost('steadyCpuPerSecond'),
          load120: cost('load120CpuPerSecond'),
        };
      }
      return [
        name,
        {
          ...selection(samples),
          rounds: samples.map((run, index) => ({
            ...selection([run], index),
            position: trials.indexOf(runs[index]) % names.length,
          })),
        },
      ] as const;
    }),
  );
}

export function chart(inputs: unknown[]) {
  if (inputs.length !== 6 && inputs.length !== 8)
    throw new Error('Expected two grids for each experiment');
  const first = object(inputs[0]);
  const both = typeof first.mode === 'string' && first.mode.includes('busy-both');
  if (both !== (inputs.length === 8)) throw new Error('Expected two grids for each experiment');
  const grids: Record<string, ReturnType<typeof curves>>[] = [{}, {}];
  for (const [i, raw] of inputs.entries()) {
    const current = object(raw);
    const paired = inputs[i % 2];
    const wide = inputs[i - (i % 2)];
    const grid = grids[i % 2];
    const group = groups[Math.floor(i / 2)];
    const field = group === 'terminal';
    if (!grid || !group) throw new Error('Missing grid or experiment');
    requireMatch([current.cols, current.rows], i % 2 ? [93, 23] : [172, 43], 'grid');
    for (const key of shared) requireMatch(current[key], first[key], key);
    requireMatch(current.rounds, object(wide).rounds, 'launch count');
    requireMatch(fixedWork(raw), fixedWork(paired), 'payloads');
    for (const name of field ? peers : ['base', 'aot']) {
      requireMatch(fingerprint(raw, name), fingerprint(wide, name), name);
    }
    const app = binary(raw, 'aot');
    requireMatch(app, binary(paired, 'aot'), 'updated build');
    requireMatch(app.compiled, true, 'compiled driver');
    if (!field) {
      requireMatch(current.counterSource, first.counterSource, 'CPU sampler');
      const base = binary(raw, 'base');
      requireMatch(base.compiled, true, 'compiled baseline');
      requireMatch(base.bounds ?? null, app.bounds ?? null, 'window dimensions');
      if (group === 'host' || group === 'link') {
        if (typeof base.host !== 'string' || base.host === app.host)
          throw new Error('Expected a host change');
        requireMatch(base, { ...app, host: base.host }, 'host comparison');
        if (group === 'link' && binary(inputs[2 + (i % 2)], 'base').host === base.host)
          throw new Error('Expected different control hosts');
      }
    }
    grid[group] = curves(raw, field, both);
  }
  return grids;
}

export function updateChart(html: string, inputs: unknown[]) {
  return replaceMeasurements(html, () => chart(inputs));
}

if (import.meta.main) {
  const paths = Bun.argv.slice(2);
  const check = paths[0] === '--check';
  if (check) paths.shift();
  const previous = paths[0] === '--previous';
  if (previous) paths.shift();
  const defaults = archives(previous);
  if (paths.length && paths.length !== defaults.length)
    throw new Error('Supply eight reports, or use --previous with the original six');
  const inputs = await Promise.all((paths.length ? paths : defaults).map(readReport));
  const html = await Bun.file(previous ? previousPage : page).text();
  const result = updateChart(html, inputs);
  if (check) {
    if (result !== html) throw new Error('Outdated latency chart');
    console.log(`All curves match the ${inputs.length} desktop archives`);
  } else process.stdout.write(result);
}
