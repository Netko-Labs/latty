import { expect, test } from 'bun:test';
import { binary } from '../../scripts/bench/terminals/cohort.ts';
import { playbackResults } from '../../scripts/bench/terminals/host-results.ts';
import {
  page,
  publishedTraces,
  traceData,
  updateTraces,
} from '../../scripts/bench/terminals/host-study.ts';
import { object } from '../../scripts/bench/terminals/validate.ts';

test('the ten-second maps match every write across the two grids and both samplers', async () => {
  const inputs = await publishedTraces();
  const html = await Bun.file(page).text();
  expect(updateTraces(html, inputs)).toBe(html);
  const { studies } = traceData(inputs);
  expect(studies.map((s) => s.driverChanged)).toEqual([true, false]);
  expect(traceData(inputs.slice(0, 4)).studies).toEqual(studies.slice(1));
  const current = traceData(inputs.slice(4, 8)).studies[0];
  expect(current?.grids[0]?.app).toEqual(studies[0]?.grids[0]?.app);
  expect(current?.grids[0]?.rows).toBeUndefined();
  const paired = traceData(inputs.slice(0, 10)).studies[0];
  expect(paired?.grids[1]?.rows).toEqual(studies[0]?.grids[1]?.rows);
  expect(paired?.grids[0]?.swap).toBeUndefined();
  const grids = studies.flatMap((s) => s.grids);
  let launches = 0;
  for (const grid of grids) {
    const sets = [grid.app, grid.field];
    if (grid.rows) sets.push(grid.rows);
    if (grid.swap) sets.push(grid.swap);
    for (const group of sets) {
      if (!group) throw new Error('Missing report');
      for (const item of Object.values(group)) {
        const codes = item.launches.map((r) => r.bins).join('');
        launches += item.launches.length;
        expect(codes).toMatch(/^[123-]+$/);
        expect(codes).toHaveLength(item.launches.length * 1200);
        expect(codes.replaceAll('-', '').length).toBe(item.seen);
        const blocks = codes.match(/.{120}/g) ?? [];
        expect(blocks.filter((b) => !b.includes('-')).length).toBe(item.complete);
        const sequences = item.launches.flatMap((run) => run.bins.split('-'));
        expect(Math.max(...sequences.map((s) => s.length))).toBe(item.longest);
        expect(item.gap99).toBeGreaterThanOrEqual(item.gap);
        expect((100 * codes.replaceAll(/[^12]/g, '').length) / codes.length).toBeCloseTo(
          item.within,
          8,
        );
      }
    }
  }
  expect(launches).toBe(180);
});

test('standalone replay uses the same pair of hosts, observer and CPU counter', async () => {
  const inputs = await publishedTraces();
  for (const [index, name] of [
    [0, 'host-repeat-2026-12-19'],
    [4, 'grouped-host-2026-12-20'],
  ] as const) {
    const current = object(inputs[index]);
    const raw = await Bun.file(
      new URL(`../../docs/benchmarks/${name}.ndjson`, import.meta.url),
    ).text();
    const rows = raw
      .trim()
      .split('\n')
      .map((s): unknown => JSON.parse(s));
    const runs = playbackResults(rows);
    const sources = object(object(rows[0]).sources);
    expect(sources.observer).toBe(current.observerSource);
    expect(sources.counter).toBe(current.counterSource);
    expect(runs).toHaveLength(2);
    for (const key of ['aot', 'base']) {
      const entry = runs.find((t) => t.binary === binary(current, key).host);
      const launches = index === 0 ? 4 : 12;
      expect(entry).toMatchObject({ launches, sent: launches * 1200 });
    }
  }
});

test('studies share their controls and disagree only where intended', async () => {
  const inputs = await publishedTraces();
  expect(() => traceData(inputs.slice(0, 7))).toThrow('both counter modes');
  expect(() => traceData([...inputs.slice(0, 4), ...inputs.slice(0, 4)])).toThrow(
    'driver transitions',
  );
  const swap = binary(inputs[11], 'aot');
  const executable = swap.executable;
  swap.executable = binary(inputs[4], 'base').executable;
  expect(() => traceData(inputs)).toThrow('Inconsistent updated host');
  swap.executable = executable;
  const control = binary(inputs[8], 'base');
  const host = control.host;
  control.host = binary(inputs[4], 'base').host;
  expect(() => traceData(inputs)).toThrow('Inconsistent single-row build');
  control.host = host;
  for (const i of [6, 7]) binary(inputs[i], 'rio').executable = 'd'.repeat(64);
  expect(() => traceData(inputs)).toThrow('Inconsistent rio');
  for (const i of [4, 5]) binary(inputs[i], 'base').engine = binary(inputs[i], 'aot').engine;
  expect(() => traceData(inputs)).toThrow('Inconsistent starting build');
});

test('a change in binary or hardware across archives invalidates the comparison', async () => {
  const inputs = await publishedTraces();
  const current = binary(inputs[2], 'aot');
  const host = current.host;
  current.host = 'changed';
  expect(() => traceData(inputs)).toThrow('Inconsistent aot');
  current.host = host;
  for (const [index, key] of [
    [1, 'base'],
    [3, 'aot'],
  ] as const) {
    const small = binary(inputs[index], key);
    expect(small.bounds).toBeUndefined();
    small.bounds = { width: 1386, height: 840 };
    expect(() => traceData(inputs)).toThrow('Inconsistent Latty bounds');
    delete small.bounds;
  }
  object(inputs[1]).cpu = 'different machine';
  expect(() => traceData(inputs)).toThrow('Inconsistent cpu');
  expect(() => updateTraces('', inputs)).toThrow('Missing measurement block');
});
