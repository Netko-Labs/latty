import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { archive, parseArchive } from '../../scripts/bench/terminals/archive.ts';
import { driver } from '../../scripts/bench/terminals/builds.ts';
import { scheduledFrames, type Traces } from '../../scripts/bench/terminals/markers.ts';
import {
  checkedMeasurements,
  headline,
  measurements,
  median,
  p95,
  resumeTrials,
  summarize,
  visualSeries,
} from '../../scripts/bench/terminals/metrics.ts';
import { cost, members, parsePs } from '../../scripts/bench/terminals/processes.ts';
import { order, PROGRAMS, pixelSize, program } from '../../scripts/bench/terminals/programs.ts';
import { data, update } from '../../scripts/bench/terminals/report.ts';
import { range, visual } from './support/visual.ts';

test('the run header fingerprints the resolved TypeScript sources and React runtime', async () => {
  const entry = join(import.meta.dir, '../main.tsx');
  const current = await driver(entry);
  expect(current.sources).toMatch(/^[a-f0-9]{64}$/);
  expect(current.react).toBe((await import('react')).version);
  expect(current.reconciler).toBeString();
  expect(await driver(entry)).toEqual(current);
});

test('size overrides contain two bounded logical dimensions', () => {
  expect(pixelSize('1392x840')).toEqual({ width: 1392, height: 840 });
  for (const value of ['0x400', '640x99', '640.5x900', '8200x210', '900xjunk', '999x800;']) {
    expect(() => pixelSize(value)).toThrow();
  }
});

test('one complete block balances launch positions and preceding programs', () => {
  for (const count of [2, 3, 4, 5, 6, 7, 8]) {
    const names = PROGRAMS.slice(0, count);
    const sets = 1 + (count % 2);
    const orders = Array.from({ length: sets * count }, (_, round) => order(names, round));
    for (const a of names) {
      for (let position = 0; position < count; position++)
        expect(orders.filter((row) => row[position] === a)).toHaveLength(sets);
      for (const b of names.filter((name) => name !== a)) {
        expect(orders.filter((row) => row[row.indexOf(a) + 1] === b)).toHaveLength(sets);
      }
    }
  }
  expect(() => program('tty')).toThrow();
});

test('resource samples exclude the probe and unrelated programs', () => {
  const ps = parsePs(
    [
      '  33 30 0:00.82 4096 /test/child',
      '  32 30 0:00.36 512 /test/workload',
      '  30  1 1:02.03 2048 /tmp/App Suite/GUI',
      '  34 32 0:00.62 128 /test/subprogram',
      '  91  1 0:04.17 256 /test/unrelated',
    ].join('\n'),
  );
  const start = members(ps, 30, 32);
  expect(start.map((p) => p.pid)).toEqual([30, 33]);
  expect(start[0]?.cpu).toBe(62030);
  expect(start[0]?.path).toBe('/tmp/App Suite/GUI');
  const end = start.map((p) => ({ ...p, cpu: p.cpu + 20 }));
  expect(cost(start, end, 40)).toEqual({
    elapsedMs: 40,
    cpuMs: 40,
    rssMiB: 6,
    byProcess: [20, 20],
  });
  expect(() => cost(end, start, 40)).toThrow();
  expect(() => cost(end, [], 40)).toThrow();
  expect(() => members(ps, 30, 91)).toThrow();
});

test('long samples keep unique markers and charge every scheduled write', () => {
  const mode = 'long-visual';
  const frames = scheduledFrames(mode);
  expect(frames).toBe(800);
  expect(() => scheduledFrames('quick long-visual')).toThrow();
  const run = visual(30, frames);
  expect(run.display.events.pop()?.[0]).toBe(2861);
  const trace: Traces = {};
  const values = visualSeries(run, trace);
  expect(values.fastMs).toHaveLength(1199);
  expect(trace.fast).toHaveLength(1200);
  expect(trace.fast?.at(-1)).toBeNull();
  expect(values.fastSeen?.[0]).toBeCloseTo((100 * 1199) / 1200);
  expect(values.screenMs).toHaveLength(800);
  const settings = { mode: 'visual', cols: 93, rows: 23 };
  expect(() => checkedMeasurements({ ...run, ...settings, version: 'v1' }, settings)).toThrow(
    'Configuration',
  );
  run.display.events.push([2862, 300000, 300001]);
  expect(() => visualSeries(run)).toThrow('ordering');
});

test('key timing uses the compositor clock, and absent paced rows stay in coverage', () => {
  const v = visualSeries(visual());
  expect(v.keysMs).toEqual(Array(6).fill(30));
  expect(v.firstKeyMs).toEqual([30]);
  expect(v.laterKeysMs).toEqual(Array(5).fill(30));
  expect(v.busyPtyMs).toEqual(Array(6).fill(10));
  expect(v.keysEchoMs).toEqual(Array(6).fill(20));
  expect(v.rowsMs).toEqual(Array(23).fill(20));
  expect(v.rowsSeen?.[0]).toBeCloseTo((100 * 23) / 24);
  expect(v.fastCpuPerSecond?.[0]).toBeCloseTo((4 * 120) / 36);
  expect(v.fastSeen).toEqual([100]);
  expect(v.fastWithin).toEqual([0]);
});

test('a fixed time budget counts neither skipped updates nor late ones', () => {
  const t = visual();
  // All updates initially take 20 ms. One is missing. Move just one
  // observation to 16 ms and one to 17 ms to cross the boundary.
  for (const event of t.display.events) {
    if (event[0] === 14) event[1] = 1426;
    if (event[0] === 15) event[1] = 1527;
  }
  expect(visualSeries(t).rowsWithin?.[0]).toBeCloseTo(100 / 24);
});

test('a 120 Hz marker gets one frame only within 8.33 ms of its own write', () => {
  const run = visual();
  const events = run.display.events;
  // ID 62 took 8 ms, 63 took 9 ms, 64 was skipped. The rest took 20 ms.
  run.display.events = events
    .filter(([id]) => id !== 64)
    .map(([id, time, arrival]) =>
      id === 62 || id === 63
        ? [id, id * 100 + (id === 62 ? 18 : 19), id * 100 + 40]
        : [id ?? 0, time ?? 0, arrival ?? 0],
    );
  Object.assign(run.cases.fast.stats, { footprintByProcessMiB: [2] });
  const traces: { fast?: (number | null)[] } = {};
  const result = visualSeries(run, traces);
  expect(traces.fast?.slice(0, 4)).toEqual([8, 9, null, 20]);
  expect(result.fastSeen?.[0]).toBeCloseTo((100 * 35) / 36);
  expect(result.fastWithin?.[0]).toBeCloseTo((100 * 2) / 36);
  expect(result.fastOneFrameWithin?.[0]).toBeCloseTo(100 / 36);
});

test('reported coverage pools raw counts even if the median run differs', () => {
  const rates = { n: 3, median: 100, p95: 100, runs: [100, 100, 100 / 3] };
  expect(headline('fastSeen', rates, 24)).toEqual({ n: 84, value: (100 * 84) / 108 });
  expect(headline('screenWithin', rates, 24)).toEqual({ n: 56, value: (100 * 56) / 72 });
  expect(headline('keysMs', rates, 24)).toEqual({ n: 3, value: 100 });
});

test('bad calibration, missing acknowledgments, duplicate IDs or impossible clocks fail', () => {
  for (const id of [0, 1, 7, 9]) {
    const t = visual();
    t.display.events.splice(id, 1);
    expect(() => visualSeries(t)).toThrow();
  }
  const inactive = visual();
  inactive.display.inactiveFrames = 1;
  expect(() => visualSeries(inactive)).toThrow();
  const duplicate = visual();
  duplicate.display.events.splice(1, 0, [0, 44, 45]);
  expect(() => visualSeries(duplicate)).toThrow();
  const early = visual();
  early.display.events[1] = [1, 101, 160];
  expect(() => visualSeries(early)).toThrow();
  const late = visual();
  late.display.keys[0] = [1, 117];
  expect(() => visualSeries(late)).toThrow();
});

test('known bulk throughput and median, tail and run reductions', () => {
  expect(median([9, 3, 2, 7])).toBe(5);
  expect(p95(range(20))).toBe(18);
  expect(() => p95([])).toThrow();
  const stats = { elapsedMs: 2000, cpuMs: 20, rssMiB: 42 };
  const flood = { data: { bytes: 4194304, ns: [40_000_000] }, stats };
  const parser = {
    plain: flood,
    logs: flood,
    tui: flood,
    idle: { stats },
    queries: { data: { ns: Array(256).fill(11250) } },
  };
  const run = {
    program: 'latty',
    version: '1',
    round: 1,
    cols: 93,
    rows: 23,
    count: 6,
    cases: parser,
    readyMs: 310,
  };
  const sustained = { stats, data: { count: 600, hz: 60, bytes: 100, ns: 10e9 } };
  const withWarm = (ns: number) => ({
    ...run,
    cases: { ...parser, warm: sustained, steady: { stats, data: { ...sustained.data, ns } } },
  });
  expect(measurements(withWarm(10e9)).steadyCpuPerSecond).toEqual([2]);
  expect(() => measurements(withWarm(11e9))).toThrow();
  const fields = measurements(run);
  expect(fields.queryUs?.[0]).toBe(11.25);
  expect(fields.idleCpuPct).toEqual([1]);
  expect(fields.logsMiBs).toEqual([100]);
  const pair = [run, { ...run, round: 2, readyMs: 290 }];
  const report = {
    protocol: 1,
    rounds: 2,
    cols: 93,
    rows: 23,
    names: ['latty'],
    trials: pair,
    finish: 'done',
    mode: 'quick parser',
  };
  const second = { ...run, program: 'rio' };
  expect(() =>
    summarize({ ...report, names: ['latty', 'rio'], rounds: 1, trials: [second, run] }),
  ).toThrow('order');
  const sample = visual();
  const combined = {
    ...report,
    cpu: 'example',
    system: 'Test',
    memoryBytes: 2 ** 30,
    start: '2026-12-18',
    mode: 'quick parser visual',
    trials: pair.map((v) => ({
      ...v,
      ...sample,
      version: '</script><script>bad</script>',
      cases: { ...v.cases, ...sample.cases },
    })),
  };
  expect(data(combined).series[0]?.metrics.rowsSeen).toEqual([
    95.8333,
    95.8333,
    46,
    [95.8333, 95.8333],
  ]);
  expect(data(combined).series[0]?.metrics.rowsWithin).toEqual([0, 0, 0, [0, 0]]);
  const template = '<script id="samples" type="application/json">{}</script>';
  const html = update(template, combined);
  expect(html).not.toContain('<script>bad');
  expect(update(html, combined)).toBe(html);
  const other = {
    ...combined,
    cols: 172,
    trials: combined.trials.map((t) => ({ ...t, cols: 172 })),
  };
  const both = update(html, combined, other);
  expect(update(both, combined, other)).toBe(both);
  expect(both).toContain('"cols":172');
  expect(() => update(html, combined, combined)).toThrow('different grid');
  expect(() => data(report)).toThrow();
  const { finish: _finish, ...header } = report;
  const options = { ...header, start: 'new', names: [program('latty')], trials: [] };
  const partial = { ...options, start: 'original', trials: [run] };
  expect(resumeTrials(partial, options)).toEqual({ start: 'original', trials: [run] });
  expect(() => resumeTrials({ ...partial, trials: [{ ...run, round: 2 }] }, options)).toThrow();
  expect(() => resumeTrials({ ...partial, rounds: 3 }, options)).toThrow();
  expect(() => resumeTrials({ ...partial, finish: 'done' }, options)).toThrow();
  expect(parseArchive(archive(report))).toEqual(report);
  expect(() => parseArchive('{"trials":[]}\n{}')).toThrow();
  expect(() => archive({ trials: [] })).toThrow();
  expect(summarize(report).latty?.readyMs).toEqual({
    median: 300,
    p95: 310,
    n: 2,
    runs: [310, 290],
  });
  expect(() => summarize({ ...report, finish: undefined })).toThrow();
  expect(() => summarize({ ...report, trials: [run, run] })).toThrow();
  expect(() => summarize({ ...report, rows: 24 })).toThrow();
  expect(() =>
    summarize({ ...report, trials: [run, { ...run, round: 2, version: '2' }] }),
  ).toThrow();
  const changed = { ...flood, data: { ...flood.data, bytes: 100 } };
  expect(() =>
    summarize({
      ...report,
      trials: [run, { ...run, round: 2, cases: { ...parser, tui: changed } }],
    }),
  ).toThrow();
});
