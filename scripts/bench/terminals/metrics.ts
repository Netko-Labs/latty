/** Keep the two clocks and completion criteria separate. A cursor response
 * establishes parser progress. Only observed IDs count as window updates. */
import { readReport } from './archive.ts';
import { order, type Program, program as parseName } from './programs.ts';

type Dict = Record<string, unknown>;
const object = (value: unknown): Dict => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Expected an object');
  return value as Dict;
};

function positive(value: unknown, zero = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (!zero && value === 0))
    throw new Error('Missing or invalid measurement');
  return value;
}

function numbers(value: unknown, count: number, zero = false): number[] {
  if (!Array.isArray(value) || value.length !== count) throw new Error('Missing or extra samples');
  return value.map((v) => positive(v, zero));
}

function indexOfTimes(data: unknown, width: number, limit: number): Map<number, number> {
  if (!Array.isArray(data)) throw new Error('Missing observer samples');
  const times = new Map<number, number>();
  let lastID = -1,
    lastTime = 0;
  for (const tuple of data) {
    const [id = -1, time = 0, arrival = time] = numbers(tuple, width, true);
    if (
      !Number.isSafeInteger(id) ||
      id <= lastID ||
      id >= limit ||
      time <= lastTime ||
      time > arrival
    )
      throw new Error(
        `Invalid observer ordering at ID ${id}/${limit}, tick ${time}, arrival ${arrival}. Previous ID ${lastID}, tick ${lastTime}.`,
      );
    times.set(id, time);
    lastID = id;
    lastTime = time;
  }
  return times;
}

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

export function visualSeries(trial: unknown): Series {
  const { count, frames, cases, display } = object(trial);
  const n = positive(count),
    length = positive(frames);
  if (!((n === 6 && length === 24) || (n === 30 && length === 120)))
    throw new Error('Invalid visual sample counts');
  const raw = object(display);
  if (raw.inactiveFrames !== 0)
    throw new Error('The terminal was not in front for every displayed marker');
  const ms = positive(raw.ratio) / 1e6;
  const offset = 2 * n + 2;
  const fast = (length * 3) / 2;
  const presented = indexOfTimes(raw.events, 3, offset + length * 2 + fast);
  const posted = indexOfTimes(raw.keys, 2, offset);
  if (!presented.has(0) || !presented.has(n + 1) || posted.size !== 2 * n)
    throw new Error('Missing calibration markers or targeted key posts');
  const result: Series = {};
  for (const [name, start, amount, hz] of [
    ['keys', 1, n, 0],
    ['busy', n + 2, n, 0],
    ['rows', offset, length, 60],
    ['screen', offset + length, length, 60],
    ['fast', offset + length * 2, fast, 120],
  ] as const) {
    const phase = object(object(cases)[name]);
    const data = object(phase.data);
    if (hz && data.hz !== hz) throw new Error('Unexpected target rate');
    if (data.first !== start) throw new Error('Unexpected marker range');
    const begins = numbers(hz ? data.starts : data.received, amount);
    const sent = numbers(data.sent, amount);
    const delays: number[] = [],
      toPty: number[] = [],
      echo: number[] = [],
      intervals: number[] = [];
    for (const [i, at] of begins.entries()) {
      const id = start + i;
      const end = sent[i] ?? -1;
      if (at > end || at < (sent[i - 1] ?? 0)) throw new Error('Inconsistent PTY clock');
      const visible = presented.get(id);
      if (hz && i > 0) intervals.push(ms * (at - (begins[i - 1] ?? 0)));
      if (!visible && hz) continue;
      const origin = hz ? at : posted.get(id);
      if (!origin || !visible || origin > at || at > visible)
        throw new Error('Missing key acknowledgment or inconsistent presentation time');
      delays.push(ms * (visible - origin));
      if (!hz) {
        toPty.push(ms * (at - origin));
        echo.push(ms * (visible - at));
      }
    }
    if (!delays.length) throw new Error('No visible updates');
    result[`${name}Ms`] = delays;
    if (name === 'keys') {
      result.firstKeyMs = delays.slice(0, 1);
      result.laterKeysMs = delays.slice(1);
    }
    if (hz) {
      result[`${name}Seen`] = [(100 * delays.length) / amount];
      // Count a scheduled packet only when its own marker was observed
      // within 1/60 s of the write. Late and unseen IDs both miss this target.
      const within = delays.filter((delay) => delay * 60 <= 1000).length;
      result[`${name}Within`] = [(100 * within) / amount];
      result[`${name}IntervalMs`] = intervals;
      result[`${name}CpuPerSecond`] = [(positive(object(phase.stats).cpuMs, true) * hz) / amount];
    } else {
      result[`${name}PtyMs`] = toPty;
      result[`${name}EchoMs`] = echo;
    }
  }
  return result;
}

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
  for (const label of ['warm', 'steady']) {
    if (!cases[label]) continue;
    const step = object(cases[label]),
      data = object(step.data),
      stats = object(step.stats);
    if (
      data.count !== 600 ||
      data.hz !== 60 ||
      positive(data.ns) < 9.95e9 ||
      positive(data.ns) > 10.5e9
    )
      throw new Error('Sustained stream missed its target');
    out[`${label}CpuPerSecond`] = [positive(stats.cpuMs, true) / 10];
    out[`${label}MiB`] = [positive(stats.rssMiB)];
  }
  if (cases.keys) Object.assign(out, visualSeries(sample));
  if (!cases.keys && !cases.idle) throw new Error('No recognized workloads');
  out.endMiB = [positive(object(object(cases.fast ?? cases.tui).stats).rssMiB)];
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
        t.cols !== cols ||
        t.rows !== rows ||
        t.count !== (mode.includes('quick') ? 6 : 30) ||
        !!cases.keys !== mode.includes('visual') ||
        !!cases.warm !== mode.includes('steady') ||
        !!cases.steady !== mode.includes('steady') ||
        !!cases.idle !== mode.includes('parser') ||
        !t.version ||
        (versions.has(program) && versions.get(program) !== t.version)
      )
        throw new Error('Configuration changed between runs');
      versions.set(program, t.version);
      if (t.display) {
        const hz = positive(object(t.display).hz);
        if (rate && rate !== hz) throw new Error('Display changed');
        rate = hz;
      }
      for (const label of ['plain', 'logs', 'tui', 'rows', 'screen', 'fast', 'warm', 'steady']) {
        if (!cases[label]) continue;
        const bytes = positive(object(object(cases[label]).data).bytes);
        if (sizes.has(label) && bytes !== sizes.get(label))
          throw new Error('Workload byte count changed');
        sizes.set(label, bytes);
      }
      all.push(measurements(t));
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
  current: { names: Program[]; rounds: number; start: string; trials: unknown[] },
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
  for (const item of trials) measurements(item);
  return { start, trials };
}

if (import.meta.main) {
  const path = Bun.argv[2];
  if (!path) throw new Error('Pass a completed JSON report');
  console.log(JSON.stringify(summarize(await readReport(path)), null, 2));
}
