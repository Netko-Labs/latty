import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readReport } from '../../scripts/bench/terminals/archive.ts';
import { ROOT } from '../../scripts/bench/terminals/programs.ts';
import { observedGaps, ranking } from '../../scripts/bench/terminals/rank.ts';
import { object } from '../../scripts/bench/terminals/validate.ts';

const load = async (name = 'field-wide') =>
  object(await readReport(join(ROOT, 'docs/benchmarks', `${name}-2026-12-19.ndjson`)));

test('a skipped ID counts against both delivered rate and the two-frame deadline', async () => {
  const data = await load();
  const report = ranking(data);
  expect(report.sent).toBe(1080);
  expect(report.hz).toBe(120);
  expect(report.results[0]).toMatchObject({ program: 'rio', seen: 1058, place: 1 });
  const latty = report.results.find((row) => row.program === 'aot');
  expect(latty?.seen).toBe(1016);
  expect(latty?.visible).toBeCloseTo(1016 / 9, 8);
  expect(latty?.within).toBeCloseTo((439 * 100) / 1080, 8);
  expect(ranking(data, 'within').results[0]?.program).toBe('alacritty');
  expect(ranking(data, 'p50').results[0]?.program).toBe('alacritty');
  expect(ranking(data, 'p95').results[1]?.program).toBe('ghostty');
  expect(ranking(data, 'rss').results[0]?.program).toBe('rio');
});

test('update spacing includes skipped frames and stops at a launch boundary', async () => {
  const sample = {
    frames: 24,
    cases: { fast: { data: { first: 62 } } },
    display: {
      ratio: 1e6,
      events: [
        [61, 10, 17],
        [62, 30, 32],
        [63, 38, 45],
        [66, 60, 90],
      ],
    },
  };
  expect(observedGaps(sample)).toEqual([8, 22]);
  expect([sample, sample].flatMap(observedGaps)).toEqual([8, 22, 8, 22]);
  const { results } = ranking(await load(), 'gap');
  const gaps = results.map((r) => r.gap);
  expect(gaps).not.toContain(null);
  expect(gaps).toEqual(gaps.toSorted((a, b) => Number(a) - Number(b)));
});

test('resource ties share the same rank and the next place skips the tie', async () => {
  const data = await load();
  if (!Array.isArray(data.trials)) throw new Error('Missing trials');
  for (const item of data.trials) {
    const row = object(item);
    if (row.program === 'aot' || row.program === 'ghostty') {
      const step = object(object(row.cases).load120);
      object(step.stats).cpuMs = 1000;
    }
  }
  const { results } = ranking(data, 'cpu');
  expect(results.slice(0, 3).map((row) => row.place)).toEqual([1, 1, 3]);
  expect(results[0]?.cpu).toBe(100);
  expect(results[2]).toMatchObject({ program: 'alacritty', cpu: 130 });
});

test('the long run derives its denominator from the number of scheduled writes', async () => {
  const report = ranking(await load('rust-wide'));
  expect(report.sent).toBe(4800);
  expect(report.results[0]).toMatchObject({ program: 'aot', seen: 4526, visible: 113.15 });
});

test('ranking rejects a mismatched build, an incomplete run and missing steady workloads', async () => {
  const data = await load();
  expect(() => ranking(data, 'score')).toThrow('Choose one');
  object(object(data.builds).aot).version = 'other';
  expect(() => ranking(data)).toThrow('version');
  expect(() => ranking({ ...data, trials: [] })).toThrow('Incomplete');
  const visual = await load('pace-small');
  expect(() => ranking(visual)).toThrow('--steady');
});
