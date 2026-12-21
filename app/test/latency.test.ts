import { expect, test } from 'bun:test';
import { latencyReport } from '../../scripts/bench/terminals/latency.ts';
import { visualSeries } from '../../scripts/bench/terminals/markers.ts';
import { visual } from './support/visual.ts';

function sample(both = false) {
  const grid = { cols: 93, rows: 23 };
  const trial = { ...visual(6, 24, both), ...grid, program: 'latty', version: 'v1', round: 1 };
  const report = {
    ...grid,
    protocol: 1,
    mode: both ? 'quick visual busy-both' : 'quick visual',
    names: ['latty'],
    rounds: 1,
    finish: 'done',
    trials: [trial],
  };
  return { trial, report };
}

test('the two halves of a key and its complete round trip use the same event', () => {
  const { report } = sample();
  const run = latencyReport(report).launches[0];
  expect(run?.idleKey.postToProgram.medianMs).toBe(10);
  expect(run?.busyKey.programToWindow.medianMs).toBe(20);
  expect(run?.busyKey.postToWindow.medianMs).toBe(30);
  expect(run?.busyKey.background).toBeNull();
});

test('the busy phase records actual repaint spacing, including bursts around keys', () => {
  const { trial, report } = sample();
  const data = trial.cases.busy.data;
  const starts = [780, 796, 814, 895, 896];
  Object.assign(data, { background: starts.length, backgroundStarts: starts });
  const result = latencyReport(report).launches[0]?.busyKey.background;
  expect(result?.hz).toBe(60);
  expect(result?.writes).toBe(5);
  expect(result?.interval.medianMs).toBe(17);
  expect(result?.interval.maxMs).toBe(81);
  expect(result?.intervalError.maxMs).toBeCloseTo(81 - 1000 / 60);
  starts[4] = 895;
  expect(() => latencyReport(report)).toThrow('Out-of-order background writes');
  starts[4] = 1500;
  expect(() => latencyReport(report)).toThrow('during the busy phase');
  starts.pop();
  expect(() => latencyReport(report)).toThrow('Missing or extra samples');
});

test('typing at 120 Hz verifies the probe and measures jitter against the shorter interval', () => {
  const { trial, report } = sample();
  const data = trial.cases.busy.data;
  report.mode = 'quick visual busy120';
  expect(() => latencyReport(report)).toThrow('background rate');
  Object.assign(data, { backgroundHz: 120 });
  expect(() => latencyReport(report)).toThrow('missing timestamps');
  Object.assign(data, { background: 3, backgroundStarts: [780, 788, 797] });
  const result = latencyReport(report).launches[0]?.busyKey.background;
  expect(result?.hz).toBe(120);
  expect(result?.interval.medianMs).toBe(8.5);
  expect(result?.intervalError.maxMs).toBeCloseTo(9 - 1000 / 120);
  report.mode = 'quick visual';
  expect(() => latencyReport(report)).toThrow('background rate');
});

test('a write without a matching marker still contributes to the producer timings', () => {
  const { trial, report } = sample();
  const fast = trial.cases.fast.data;
  fast.sent[1] = (fast.starts[1] ?? 0) + 12;
  trial.display.events = trial.display.events.filter(([id]) => id !== fast.first + 1);
  const result = latencyReport(report).launches[0]?.fast;
  expect(result?.scheduled).toBe(36);
  expect(result?.observed).toBe(35);
  expect(result?.writesOverPeriod).toBe(1);
  expect(result?.writeDuration.maxMs).toBe(12);
  expect(result?.writeToWindow.medianMs).toBe(20);
});

test('each load has its own calibration, input clock and PTY receipts in a shared launch', () => {
  const { trial, report } = sample(true);
  const fast = trial.cases.busy120;
  if (!fast) throw new Error('Missing 120 Hz key trace');
  Object.assign(trial.cases.busy.data, {
    backgroundHz: 60,
    background: 3,
    backgroundStarts: [780, 796, 814],
  });
  Object.assign(fast.data, {
    backgroundHz: 120,
    background: 3,
    backgroundStarts: [1480, 1488, 1496],
  });
  for (const pair of trial.display.keys) {
    if (pair[0] && pair[0] > 14 && pair[1]) pair[1] -= 5;
  }
  const run = latencyReport(report).launches[0];
  expect(run?.busyKey.background?.interval.medianMs).toBe(17);
  expect(run?.busy120Key?.background?.interval.medianMs).toBe(8);
  expect(run?.busyKey.postToWindow.medianMs).toBe(30);
  expect(run?.busy120Key?.postToWindow.medianMs).toBe(35);
  expect(run?.busy120Key?.postToProgram.medianMs).toBe(15);
  expect(run?.fast.observed).toBe(36);
  const mixed = { ...report, mode: 'quick visual' };
  expect(() => latencyReport(mixed)).toThrow('Configuration changed');
  Object.assign(fast.data, { backgroundHz: 60 });
  expect(() => latencyReport(report)).toThrow('background rate');
  Object.assign(fast.data, { backgroundHz: 120 });
  trial.display.events = trial.display.events.filter(([id]) => id !== 14);
  expect(() => latencyReport(report)).toThrow('Missing calibration');
});

test('a 24 MHz clock includes exact refresh deadlines and excludes the next tick', () => {
  const { report, trial } = sample();
  trial.display.ratio = 1e9 / 24_000_000;
  const fast = trial.cases.fast.data;
  fast.starts = fast.starts.map((_, i) => (i + 1) * 1_000_000);
  fast.sent = fast.starts.map((start, i) => start + (i === 1 ? 200_001 : 200_000));
  trial.display.events = trial.display.events.map((event) => {
    const index = (event[0] ?? -1) - fast.first;
    const start = fast.starts[index];
    if (start === undefined) return event;
    const tick = start + ([200_000, 200_001, 400_000][index] ?? 400_001);
    return [fast.first + index, tick, tick + 1];
  });
  const out = latencyReport(report).launches[0]?.fast;
  expect(out?.within60HzPeriod).toBe(3);
  expect(out?.writesOverPeriod).toBe(1);
  Object.assign(trial.cases.fast.stats, { footprintByProcessMiB: [2] });
  const series = visualSeries(trial);
  expect(series.fastWithin?.[0]).toBeCloseTo(300 / 36);
  expect(series.fastOneFrameWithin?.[0]).toBeCloseTo(100 / 36);
});

test('the lower bound accounts for a late first write', () => {
  const { trial, report } = sample();
  // 12 ticks per millisecond, so a 120 Hz period is 100 ticks.
  trial.display.ratio = 1e6 / 12;
  const fast = trial.cases.fast.data;
  fast.starts[0] = (fast.starts[0] ?? 0) + 12;
  fast.sent[0] = (fast.sent[0] ?? 0) + 12;
  const result = latencyReport(report).launches[0]?.fast;
  expect(result?.startLatenessLowerBound.maxMs).toBeCloseTo(1);
  expect(result?.startLatenessLowerBound.medianMs).toBeCloseTo(0);
  expect(result?.startsOverPeriod).toBe(0);
  expect(result?.within60HzPeriod).toBe(36);
});

test('alternating short and long writes have a stable pace but uneven spacing', () => {
  const { report, trial } = sample();
  const fast = trial.cases.fast.data;
  const first = fast.starts[0] ?? 0;
  fast.starts = fast.starts.map((_, i) => first + (i * 1000) / 120 + (i % 2) * 2);
  fast.sent = fast.starts.map((start) => start + 1);
  trial.display.events = trial.display.events.filter(([id]) => id !== fast.first + 2);
  const result = latencyReport(report).launches[0]?.fast;
  expect(result?.writeInterval.p95Ms).toBeCloseTo(1000 / 120 + 2);
  expect(result?.intervalError.medianMs).toBeCloseTo(2);
  expect(result?.intervalError.maxMs).toBeCloseTo(2);
});

test('incomplete and unfocused experiments cannot be used for timing', () => {
  const { trial, report } = sample();
  expect(() => latencyReport({ ...report, rounds: 2 })).toThrow('Incomplete');
  trial.display.inactiveFrames = 1;
  expect(() => latencyReport(report)).toThrow('front');
});
