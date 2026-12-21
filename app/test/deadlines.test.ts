import { expect, test } from 'bun:test';
import { readReport } from '../../scripts/bench/terminals/archive.ts';
import { binary, replaceMeasurements } from '../../scripts/bench/terminals/cohort.ts';
import { archives, chart, cumulative, page } from '../../scripts/bench/terminals/deadlines.ts';
import { measurements, median, p95 } from '../../scripts/bench/terminals/metrics.ts';
import { ranking } from '../../scripts/bench/terminals/rank.ts';
import { object } from '../../scripts/bench/terminals/validate.ts';

test('each deadline includes exact ties and excludes later samples, even beyond 50 ms', () => {
  const samples = [50.1, 0, 50, 25, 25, 25.001, 16.667, 16.666];
  const points = cumulative(samples);
  expect(points).toHaveLength(121);
  expect(points[0]).toBe(1);
  expect(points[40]).toBe(2);
  expect(points[60]).toBe(5);
  expect(points[120]).toBe(7);
  expect(points).toEqual(points.toSorted((a, b) => a - b));
  expect(samples[0]).toBe(50.1);
});

test('each experiment counts every scheduled ID and agrees with the ranking script', async () => {
  const reports = await Promise.all(archives().map(readReport));
  const grids = chart(reports);
  const html = await Bun.file(page).text();
  expect(replaceMeasurements(html, () => grids)).toBe(html);
  for (const [i, raw] of reports.entries()) {
    const { results, sent, rounds } = ranking(raw);
    const group = i < 2 ? 'app' : i < 4 ? 'host' : 'terminal';
    const trials = object(raw).trials;
    if (!Array.isArray(trials)) throw new Error('No ordered trials');
    for (const row of results) {
      const entry = object(grids[i % 2]?.[group]?.[row.program]);
      const fast = object(entry.fast);
      expect(fast.all).toBe(sent);
      expect(fast.shown).toBe(row.seen);
      expect(fast.p50).toBe(row.p50);
      expect(fast.p95).toBe(row.p95);
      expect(entry.load120).toBe(row.cpu);
      expect(object(entry.keys).all).toBe(30 * Number(rounds));
      expect(object(entry.busy).p50).toBe(row.busy);
      expect(object(entry.screen).all).toBe(800 * Number(rounds));
      expect(object(entry.rows).all).toBe(800 * Number(rounds));
      if (!Array.isArray(fast.cdf)) throw new Error('Missing deadline counts');
      expect((100 * fast.cdf[40]) / sent).toBeCloseTo(row.within, 8);
      expect(fast.cdf[120]).toBeLessThanOrEqual(row.seen);

      if (!Array.isArray(entry.rounds)) throw new Error('No per-round data');
      expect(entry.rounds).toHaveLength(Number(rounds));
      const tally = new Array<number>(121).fill(0);
      for (const [index, run] of entry.rounds.entries()) {
        const trial = object(trials[index * results.length + run.position]);
        expect(trial.program).toBe(row.program);
        expect(trial.round).toBe(index + 1);
        const values = measurements(trial);
        expect(run.load120).toBe(values.load120CpuPerSecond?.[0]);
        expect(run.steady).toBe(values.steadyCpuPerSecond?.[0]);
        for (const phase of ['fast', 'screen', 'rows', 'keys', 'busy']) {
          const delays = values[`${phase}Ms`] ?? [];
          expect(run[phase].all).toBe(Number(object(entry[phase]).all) / Number(rounds));
          expect(run[phase].shown).toBe(delays.length);
          expect(run[phase].p50).toBe(median(delays));
          expect(run[phase].p95).toBe(p95(delays));
        }
        for (const [k, n] of tally.entries()) tally[k] = n + run.fast.cdf[k];
      }
      expect(tally).toEqual(fast.cdf);
    }
  }
});

test('a host comparison rejects a second change even if both grids agree', async () => {
  const reports = await Promise.all(archives().map(readReport));
  for (const host of reports.slice(2, 4)) binary(host, 'base').engine = '0'.repeat(64);
  expect(() => chart(reports)).toThrow('Inconsistent host comparison');
  expect(() => chart(reports.slice(1))).toThrow('Expected two grids');
});
