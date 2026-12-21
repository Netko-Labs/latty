import { expect, test } from 'bun:test';
import { checkedMeasurements } from '../../scripts/bench/terminals/metrics.ts';
import { cost, type Usage } from '../../scripts/bench/terminals/processes.ts';
import { counters, resourceSeries } from '../../scripts/bench/terminals/usage.ts';

const group: Usage[] = [
  { pid: 31, ppid: 1, path: 'latty', cpu: 50, rss: 1 },
  { pid: 32, ppid: 31, path: 'mirin-metal-host', cpu: 80, rss: 2 },
];

const early =
  '31 9999999999999999998 50015125 1048576 2097152 6291456 1 5\n32 17 80123125 2097152 3145728 3145728 4 6\n';
const late =
  '31 9999999999999999998 50515125 2097152 1048576 6291456 11 10\n32 17 80373125 4194304 3145728 5242880 94 12\n';
const sample = (text: string) => cost(counters(group, early), counters(group, text), 10000);

test('sustained output can finish at cooldown without capture or parser phases', () => {
  const stats = sample(late);
  const stream = (hz: number) => ({ stats, data: { hz, count: 10 * hz, ns: 10e9 } });
  const cases = {
    warm: stream(60),
    steady: stream(60),
    load120: stream(120),
    rest: { stats: { ...stats, footprintByProcessMiB: [1, 2], elapsedMs: 5000 } },
  };
  const options = { mode: 'steady load120 resources', cols: 93, rows: 23 };
  const run = {
    ...options,
    version: 'test',
    program: 'ghostty',
    processes: ['gui', 'child'],
    count: 30,
    readyMs: 50,
    cases,
  };
  const result = checkedMeasurements(run, options);
  expect(result.endFootprintMiB).toEqual([3]);
  expect(result.endMiB).toEqual([6]);
  expect(result.load120GuiCpuPerSecond?.[0]).toBeCloseTo(0.05, 8);
  expect(result.fastMs).toBeUndefined();
  expect(result.keysMs).toBeUndefined();
  expect(() => checkedMeasurements({ ...run, display: {} }, options)).toThrow('without capture');
  expect(() =>
    checkedMeasurements({ ...run, cases: { ...cases, rest: undefined } }, options),
  ).toThrow();
  expect(() =>
    checkedMeasurements({ ...run, cases: { ...cases, fast: stream(120) } }, options),
  ).toThrow();
  expect(() =>
    checkedMeasurements({ ...run, count: 6 }, { ...options, mode: options.mode + ' quick' }),
  ).toThrow();
});

test('sub-millisecond CPU, simultaneous footprints and work per process', () => {
  const stats = sample(late);
  expect(stats.cpuMs).toBeCloseTo(0.75, 8);
  expect(stats.byProcess[0]).toBeCloseTo(0.5, 8);
  expect(stats.rssMiB).toEqual(6);
  expect(stats.rssByProcessMiB).toEqual([2, 4]);
  expect(stats.footprintByProcessMiB).toEqual([1, 3]);
  expect(stats.peakFootprintByProcessMiB).toEqual([6, 5]);
  expect(stats.instructionsByProcess).toEqual([10, 90]);
  expect(stats.cyclesByProcess).toEqual([5, 6]);
  const result = resourceSeries({ steady: { stats }, fast: { stats } }, ['driver', 'gui']);
  expect(result.endFootprintMiB).toEqual([4]);
  expect(result.steadyMillionInstructionsPerSecond).toEqual([0.00001]);
  expect(result.steadyMillionCyclesPerSecond).toEqual([0.0000011]);
  expect(result.steadyGuiMillionCyclesPerSecond).toEqual([0.0000006]);
  expect(result.fastGuiMillionCyclesPerSecond).toBeUndefined();
  expect(result.steadyGuiCpuPerSecond?.[0]).toBeCloseTo(0.025, 8);
  expect(result.steadyGuiMillionInstructionsPerSecond).toEqual([0.000009]);
  expect(result.steadyGuiMiB).toEqual([4]);
  expect(result.steadyGuiFootprintMiB).toEqual([3]);
  const reordered = resourceSeries({ load120: { stats } }, ['gui', 'driver']);
  expect(reordered.load120GuiMiB).toEqual([2]);
  expect(reordered.load120GuiMillionCyclesPerSecond).toEqual([0.0000005]);
  expect(() => resourceSeries({ load120: { stats } }, ['gui', 'gui'])).toThrow('Ambiguous');
});

test('missing counters, replacement PIDs and backwards clocks fail', () => {
  for (const bad of [
    late.split('\n')[0] ?? '',
    late.replace('32 ', '31 '),
    late.replace('9999999999999999998', '9999999999999999999'),
    late.replace('50515125', '1'),
    late.replace('94 12', '1 12'),
    late.replace('11 10', '11 2'),
    late.replace('6291456', '1'),
    late.replace('17', '0'),
    late.replace('11 10', 'NaN 10'),
  ])
    expect(() => sample(bad)).toThrow();
});

test('a report cannot change process counts or silently count peak memory as current', () => {
  const stats = sample(late);
  for (const invalid of [
    { cpuMs: 1 },
    { rssMiB: 15 },
    { footprintByProcessMiB: [2, 9] },
    { byProcess: [1] },
    { instructionsByProcess: [1] },
    { cyclesByProcess: [1, -1] },
  ])
    expect(() =>
      resourceSeries({ fast: { stats: { ...stats, ...invalid } } }, ['driver', 'gui']),
    ).toThrow();
  expect(() => resourceSeries({ fast: { stats } }, ['driver'])).toThrow();
  expect(resourceSeries({ fast: { stats: cost(group, group, 10000) } }, ['driver', 'gui'])).toEqual(
    {},
  );
});
