/** Small, auditable data set for the CPU, memory and frame delivery report.
 * Every total is calculated within one launch before taking its median. */
import { type Traces, visualSeries } from './markers.ts';
import { headline, type Metric, median, summarize } from './metrics.ts';
import { type Program, program } from './programs.ts';
import { numbers, object, positive } from './validate.ts';

const compact = (value: number) => Number(value.toFixed(4));
const labels = ['driver', 'gui', 'engine'] as const;
const phases = ['load120', 'steady', 'idle', 'rest'] as const;
type Phase = (typeof phases)[number];
type Dict = Record<string, unknown>;

function sample(trial: Dict, phase: Phase, detailed: boolean) {
  const stats = object(object(object(trial.cases)[phase]).stats);
  // The counter surrounds the stream, including its setup and drain. Use
  // its scheduled length, like the CLI. Quiet periods use elapsed time.
  const seconds = phase === 'idle' || phase === 'rest' ? positive(stats.elapsedMs) / 1000 : 10;
  const totals = [positive(stats.cpuMs, true) / seconds, positive(stats.rssMiB)];
  if (!detailed) return { totals, parts: [] };
  const roles = trial.processes;
  if (!Array.isArray(roles)) throw new Error('Expected process roles');
  const cpu = numbers(stats.byProcess, labels.length, true);
  const rss = numbers(stats.rssByProcessMiB, labels.length);
  const footprint = numbers(stats.footprintByProcessMiB, labels.length);
  totals.push(footprint.reduce((sum, n) => sum + n, 0));
  const parts = labels.map((label) => {
    const i = roles.indexOf(label);
    return [positive(cpu[i], true) / seconds, positive(rss[i]), positive(footprint[i])];
  });
  return { totals, parts };
}

function costs(trials: Dict[], phase: Phase, detailed: boolean) {
  const samples = trials.map((row) => sample(row, phase, detailed));
  const byMetric = (rows: number[][]) =>
    (rows[0] ?? []).map((_, i) => compact(median(rows.map((row) => positive(row[i], true)))));
  const values = samples.map((row) => row.totals);
  return {
    total: byMetric(values),
    parts: detailed ? labels.map((_, i) => byMetric(samples.map((row) => row.parts[i] ?? []))) : [],
    runs: values.map((run) => run.map(compact)),
  };
}

function build(id: Program, trials: Dict[], metrics: Record<string, Metric>, detailed: boolean) {
  const get = (key: string) => {
    const metric = metrics[key];
    if (!metric) throw new Error(`No ${key} in ${id}`);
    return metric;
  };
  const latency = (key: string) => {
    const { median, p95 } = get(key);
    return [compact(median), compact(p95)];
  };
  const frames = positive(trials[0]?.frames);
  const traces = trials.map((trial) => {
    const timings: Traces = {};
    visualSeries(trial, timings);
    return timings;
  });
  function delivery(key: keyof Traces) {
    const count = (suffix: string) => headline(key + suffix, get(key + suffix), frames).n;
    const runs = traces.map((trace) => {
      const times = trace[key];
      if (!times || times.length !== (key === 'fast' ? frames * 1.5 : frames))
        throw new Error('Missing scheduled updates');
      // Preserve exact delays through the budget comparisons in the chart.
      return times;
    });
    const observed = count('Seen');
    if (observed !== get(`${key}Ms`).n) throw new Error('Unexpected marker count');
    // Calculate cost per seen ID using CPU from the very same observed
    // writes. Never divide a separate sustained measurement by this count.
    const cpu = trials.reduce((sum, trial) => {
      const stats = object(object(object(trial.cases)[key]).stats);
      return sum + positive(stats.cpuMs, true);
    }, 0);
    let gap = 0;
    for (const times of runs) {
      let missing = 0;
      for (const time of times) {
        missing = time === null ? missing + 1 : 0;
        gap = Math.max(gap, missing);
      }
    }
    return {
      runs,
      gap,
      cpuPerSeen: compact(cpu / observed),
      ms: latency(`${key}Ms`),
      observed,
      within: count('Within'),
      first:
        key === 'fast'
          ? count('OneFrameWithin')
          : runs.flat().filter((ms) => ms !== null && ms * 120 <= 1000).length,
    };
  }
  return {
    id,
    version: trials[0]?.version,
    phases: phases.map((phase) => costs(trials, phase, detailed)),
    delivery: [delivery('fast'), delivery('screen')],
    keys: latency('keysMs'),
    busy: latency('busyMs'),
    launch: compact(get('readyMs').median),
  };
}

const local: Program[] = ['prior', 'base', 'latty', 'aot'];
const field: Program[] = ['base', 'aot', 'ghostty', 'alacritty', 'wezterm', 'rio'];

export function study(input: unknown) {
  const summary = summarize(input);
  const { rounds, names, trials, cols, rows, mode, start, cpu, system } = object(input);
  if (
    !Array.isArray(names) ||
    !Array.isArray(trials) ||
    typeof mode !== 'string' ||
    typeof start !== 'string' ||
    !mode.includes('load120') ||
    !mode.includes('parser') ||
    !mode.includes('visual') ||
    mode.includes('quick')
  )
    throw new Error('Run the full benchmark with --visual --steady');
  if (trials.some((item) => object(object(item).display).hz !== 120))
    throw new Error('Expected a 120 Hz display throughout');
  const detailed = mode.includes('resources');
  const expected = detailed ? local : field;
  if (
    !Bun.deepEquals(names.map(program).toSorted(), expected.toSorted()) ||
    positive(rounds) % expected.length !== 0
  )
    throw new Error('Expected complete balanced rounds');
  const runs = trials.map(object);
  return {
    cols,
    rows,
    detailed,
    rounds,
    cpu,
    system,
    date: start.slice(0, 10),
    series: expected.map((name) =>
      build(
        name,
        runs.filter((t) => t.program === name),
        summary[name] ?? {},
        detailed,
      ),
    ),
  };
}
