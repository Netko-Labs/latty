/** Keep the two clocks and completion criteria separate. A cursor response
 * establishes parser progress. Only observed IDs count as window updates. */

import { readReport } from './archive.ts';
import { backgroundHz, scheduledFrames, visualSeries } from './markers.ts';
import { order, type Program, program as parseName } from './programs.ts';
import { resourceSeries } from './usage.ts';
import { numbers, object, positive } from './validate.ts';

export { visualSeries };

function finite(values: number[]): number[] {
  if (!values.length || values.some((v) => !Number.isFinite(v) || v < 0))
    throw new Error('Invalid time sequence');
  return values.toSorted((a, b) => a - b);
}

export function median(values: number[]): number {
  const sorted = finite(values);
  return (
    ((sorted[Math.floor(sorted.length / 2)] ?? 0) +
      (sorted[Math.floor((sorted.length - 1) / 2)] ?? 0)) /
    2
  );
}

export function p95(values: number[]): number {
  return finite(values)[Math.ceil(0.95 * values.length) - 1] ?? 0;
}

export type Series = Record<string, number[]>;
const single = (name: string, n: number): Series => ({ [name]: [n] });

export function measurements(trial: unknown): Series {
  const sample = object(trial),
    cases = object(sample.cases);
  const out = single('readyMs', positive(sample.readyMs));
  if (cases.idle) {
    const idle = object(object(cases.idle).stats);
    out.idleMiB = [positive(idle.rssMiB)];
    out.idleCpuPct = [(100 * positive(idle.cpuMs, true)) / positive(idle.elapsedMs)];
    const queries = object(object(cases.queries).data);
    out.queryUs = numbers(queries.ns, 256).map((n) => n / 1000);
    for (const label of ['plain', 'logs', 'tui']) {
      const value = object(cases[label]),
        data = object(value.data);
      const size = positive(data.bytes) / 1048576;
      const times = numbers(data.ns, sample.count === 6 ? 1 : 4);
      out[`${label}MiBs`] = times.map((ns) => (size * 1e9) / ns);
      out[`${label}CpuPerMiB`] = [positive(object(value.stats).cpuMs, true) / size / times.length];
    }
  }
  for (const label of ['warm', 'steady', 'load120']) {
    if (!cases[label]) continue;
    const step = object(cases[label]),
      data = object(step.data),
      stats = object(step.stats);
    const hz = label === 'load120' ? 120 : 60;
    if (
      data.count !== hz * 10 ||
      data.hz !== hz ||
      positive(data.ns) < 9.95e9 ||
      positive(data.ns) > 10.5e9
    )
      throw new Error('Sustained stream missed its target');
    out[`${label}CpuPerSecond`] = [positive(stats.cpuMs, true) / 10];
    out[`${label}MiB`] = [positive(stats.rssMiB)];
  }
  if (cases.rest) {
    const stats = object(object(cases.rest).stats);
    if (positive(stats.elapsedMs) < 4900) throw new Error('Incomplete cooldown');
    out.restCpuPct = [(100 * positive(stats.cpuMs, true)) / positive(stats.elapsedMs)];
    out.restMiB = [positive(stats.rssMiB)];
  }
  if (cases.keys) Object.assign(out, visualSeries(sample));
  if (Array.isArray(sample.processes)) Object.assign(out, resourceSeries(cases, sample.processes));
  if (!cases.keys && !cases.idle) {
    const steady = ['warm', 'steady', 'load120', 'rest'];
    if (
      sample.display ||
      Object.keys(cases).length !== steady.length ||
      steady.some((key) => !cases[key])
    )
      throw new Error('Expected the four sustained phases without capture');
  }
  out.endMiB = [positive(object(object(cases.fast ?? cases.rest ?? cases.tui).stats).rssMiB)];
  return out;
}

export type Metric = { median: number; p95: number; n: number; runs: number[] };
export type Summary = Record<string, Record<string, Metric>>;

// For a percentage, pool observed counts across launches. Recover the
// integers before display rounding. Other metrics pool samples in summarize.
export function headline(key: string, metric: Metric, frames: number) {
  if (!key.endsWith('Seen') && !key.endsWith('Within'))
    return { n: metric.n, value: metric.median };
  const sent = frames * (key.startsWith('fast') ? 1.5 : 1);
  const n = metric.runs.reduce((count, pct) => count + Math.round((pct * sent) / 100), 0);
  return { n, value: (100 * n) / (sent * metric.runs.length) };
}

function validateOrder(names: Program[], trials: unknown[]) {
  for (const [i, item] of trials.entries()) {
    const round = Math.floor(i / names.length);
    const row = object(item);
    if (row.round !== round + 1 || row.program !== order(names, round)[i % names.length])
      throw new Error('Unexpected trial order');
  }
}

type Settings = { mode: string; cols: unknown; rows: unknown };

export function checkedMeasurements(item: unknown, { mode, cols, rows }: Settings) {
  const t = object(item);
  const cases = object(t.cases);
  const detailed = mode.includes('resources');
  const steady = mode.includes('steady');
  const both = mode.includes('busy-both');
  const hz = backgroundHz(mode);
  if (
    t.cols !== cols ||
    t.rows !== rows ||
    t.count !== (mode.includes('quick') ? 6 : 30) ||
    !!cases.keys !== mode.includes('visual') ||
    !!cases.busy120 !== both ||
    (both && (!cases.keys || hz !== 60)) ||
    (hz === 120 && !cases.keys) ||
    (mode.includes('visual') && t.frames !== scheduledFrames(mode)) ||
    (steady && mode.includes('quick')) ||
    !!cases.warm !== steady ||
    !!cases.steady !== steady ||
    !!cases.load120 !== mode.includes('load120') ||
    (!!cases.load120 && !steady) ||
    !!cases.rest !== !!cases.load120 ||
    !!cases.idle !== mode.includes('parser') ||
    !t.version
  )
    throw new Error('Configuration changed between runs');
  function checkBackground(name: 'busy' | 'busy120', expected: number) {
    const data = object(object(cases[name]).data);
    if (!both && expected === 60 && data.backgroundHz === undefined) return;
    if (data.backgroundHz !== expected || data.backgroundStarts === undefined)
      throw new Error('Unexpected busy key background rate or missing timestamps');
  }
  if (cases.keys) checkBackground('busy', hz);
  if (both) checkBackground('busy120', 120);
  const values = measurements(t);
  if (detailed !== !!values.endFootprintMiB?.length)
    throw new Error('Missing or unexpected process counters');
  if (
    detailed &&
    (t.program === 'latty' || t.program === 'base' || t.program === 'aot' || t.program === 'prior')
  ) {
    if (!Array.isArray(t.processes) || t.processes.toSorted().join('/') !== 'driver/engine/gui')
      throw new Error('Expected one Latty driver, host and engine');
  }
  return values;
}

export function summarize(input: unknown): Summary {
  const { names, rounds, finish, trials, cols, rows, mode, protocol } = object(input);
  const n = positive(rounds);
  if (
    protocol !== 1 ||
    typeof mode !== 'string' ||
    !finish ||
    !Array.isArray(trials) ||
    !Array.isArray(names) ||
    !Number.isInteger(n) ||
    !names.length ||
    trials.length !== n * names.length ||
    new Set(names).size !== names.length
  )
    throw new Error('Incomplete or unknown benchmark');
  validateOrder(names.map(parseName), trials);
  const groups: Summary = Object.create(null);
  const sizes = new Map<string, number>();
  const versions = new Map<string, unknown>();
  let rate: unknown;
  for (const program of names) {
    if (typeof program !== 'string') throw new Error('Invalid terminal');
    const all: Series[] = [];
    for (const trial of trials.filter((item) => object(item).program === program)) {
      const t = object(trial),
        cases = object(t.cases);
      if (
        t.round !== all.length + 1 ||
        (versions.has(program) && versions.get(program) !== t.version)
      )
        throw new Error('Configuration changed between runs');
      const values = checkedMeasurements(t, { mode, cols, rows });
      versions.set(program, t.version);
      if (t.display) {
        const hz = positive(object(t.display).hz);
        if (rate && rate !== hz) throw new Error('Display changed');
        rate = hz;
      }
      for (const label of [
        'plain',
        'logs',
        'tui',
        'rows',
        'screen',
        'fast',
        'warm',
        'steady',
        'load120',
      ]) {
        if (!cases[label]) continue;
        const bytes = positive(object(object(cases[label]).data).bytes);
        if (sizes.has(label) && bytes !== sizes.get(label))
          throw new Error('Workload byte count changed');
        sizes.set(label, bytes);
      }
      all.push(values);
    }
    if (all.length !== n) throw new Error(`Missing run of ${program}`);
    const fields: Record<string, Metric> = {};
    for (const field of Object.keys(all[0] ?? {})) {
      const samples = all.map((run) => run[field] ?? []);
      const pooled = samples.flat();
      fields[field] = {
        median: median(pooled),
        p95: p95(pooled),
        n: pooled.length,
        runs: samples.map(median),
      };
    }
    groups[program] = fields;
  }
  return groups;
}

// Reuse only an initial, validated sequence from the same build and options.
// An interrupted attempt never displaces a completed result.
export function resumeTrials(
  saved: unknown,
  current: Settings & { names: Program[]; rounds: number; start: string; trials: unknown[] },
) {
  const { start, trials, ...actual } = object(saved);
  const { start: _start, trials: _trials, ...expected } = current;
  if (
    typeof start !== 'string' ||
    !Array.isArray(trials) ||
    !Bun.deepEquals(actual, expected) ||
    trials.length >= current.rounds * current.names.length
  )
    throw new Error('Incompatible or finished checkpoint');
  validateOrder(current.names, trials);
  for (const item of trials) checkedMeasurements(item, current);
  return { start, trials };
}

if (import.meta.main) {
  const path = Bun.argv[2];
  if (!path) throw new Error('Pass a completed JSON report');
  console.log(JSON.stringify(summarize(await readReport(path)), null, 2));
}
