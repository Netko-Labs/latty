/** Audit the producer, key round trip and compositor delays of each launch.
 * Reuse a completed desktop capture. No key posting or window access here. */
import { readReport } from './archive.ts';
import { backgroundHz, type Traces, visualSeries } from './markers.ts';
import { median, p95, summarize } from './metrics.ts';
import { numbers, object, positive } from './validate.ts';

function timing(values: number[] = []) {
  return { medianMs: median(values), p95Ms: p95(values), maxMs: Math.max(...values) };
}

function launch(raw: unknown, hz: number) {
  const trial = object(raw);
  const ms = positive(object(trial.display).ratio) / 1e6;
  const traces: Traces = {};
  const series = visualSeries(raw, traces);
  function typing(name: 'keys' | 'busy' | 'busy120') {
    return {
      postToProgram: timing(series[`${name}PtyMs`]),
      programToWindow: timing(series[`${name}EchoMs`]),
      postToWindow: timing(series[`${name}Ms`]),
    };
  }
  function redraw(name: 'screen' | 'fast') {
    const data = object(object(object(trial.cases)[name]).data);
    const trace = traces[name] ?? [];
    const starts = numbers(data.starts, trace.length);
    const sent = numbers(data.sent, trace.length);
    const hz = positive(data.hz);
    const writes = sent.map((end, i) => (end - positive(starts[i])) * ms);
    const gaps = starts.slice(1).map((start, i) => (start - positive(starts[i])) * ms);
    // Absolute deadlines have an unknown origin. Subtract the earliest
    // offset to bound how late a start was, even when write zero was late.
    const first = positive(starts[0]);
    const offsets = starts.map((start, i) => (start - first) * ms - (1000 * i) / hz);
    const earliest = Math.min(...offsets);
    const late = offsets.map((offset) => offset - earliest);
    const seen = trace.filter((delay) => delay !== null);
    return {
      hz,
      scheduled: trace.length,
      observed: seen.length,
      within60HzPeriod: seen.filter((delay) => delay * 60 <= 1000).length,
      writeToWindow: timing(seen),
      writeDuration: timing(writes),
      writeInterval: timing(gaps),
      intervalError: timing(gaps.map((gap) => Math.abs(gap - 1000 / hz))),
      startLatenessLowerBound: timing(late),
      writesOverPeriod: writes.filter((duration) => duration * hz > 1000).length,
      startsOverPeriod: late.filter((delay) => delay * hz > 1000).length,
    };
  }
  function busy(name: 'busy' | 'busy120', rate: number) {
    const intervals = series[`${name}BackgroundIntervalMs`];
    return {
      ...typing(name),
      background: intervals
        ? {
            hz: rate,
            writes: intervals.length + 1,
            interval: timing(intervals),
            intervalError: timing(intervals.map((gap) => Math.abs(gap - 1000 / rate))),
          }
        : null,
    };
  }
  return {
    program: trial.program,
    round: trial.round,
    idleKey: typing('keys'),
    busyKey: busy('busy', hz),
    ...(series.busy120Ms ? { busy120Key: busy('busy120', 120) } : {}),
    screen: redraw('screen'),
    fast: redraw('fast'),
  };
}

export function latencyReport(report: unknown) {
  // Reject partial sessions, changed grids, lost focus and mismatched workloads.
  summarize(report);
  const { trials, mode, cols, rows } = object(report);
  if (!Array.isArray(trials) || typeof mode !== 'string' || !mode.includes('visual'))
    throw new Error('Expected a completed visual benchmark');
  return { cols, rows, launches: trials.map((trial) => launch(trial, backgroundHz(mode))) };
}

if (import.meta.main) {
  const file = Bun.argv[2];
  if (!file) throw new Error('Pass a visual JSON or NDJSON report');
  console.log(JSON.stringify(latencyReport(await readReport(file)), null, 2));
}
