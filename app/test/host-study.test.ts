import { expect, test } from 'bun:test';
import { binary } from '../../scripts/bench/terminals/cohort.ts';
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
  const { grids } = traceData(inputs);
  let launches = 0;
  for (const grid of grids) {
    for (const group of [grid.app, grid.field]) {
      if (!group) throw new Error('Missing report');
      for (const item of Object.values(group)) {
        const codes = item.launches.map((r) => r.bins).join('');
        launches += item.launches.length;
        expect(codes).toMatch(/^[123-]+$/);
        expect(codes).toHaveLength(item.launches.length * 1200);
        expect(codes.replaceAll('-', '').length).toBe(item.seen);
        expect((100 * codes.replaceAll(/[^12]/g, '').length) / codes.length).toBeCloseTo(
          item.within,
          8,
        );
      }
    }
  }
  expect(launches).toBe(66);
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
