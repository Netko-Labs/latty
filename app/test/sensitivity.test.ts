import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readReport } from '../../scripts/bench/terminals/archive.ts';
import { ROOT } from '../../scripts/bench/terminals/programs.ts';
import { ranking } from '../../scripts/bench/terminals/rank.ts';
import { firstSightings, sensitivity } from '../../scripts/bench/terminals/sensitivity.ts';
import { object } from '../../scripts/bench/terminals/validate.ts';

test('the first-sighting audit allows only already observed markers to repeat', () => {
  const events = [
    [4, 40, 42],
    [6, 60, 68],
    [4, 70, 70],
    [6, 85, 90],
  ];
  expect(firstSightings(events)).toEqual(events.slice(0, 2));
  expect(events).toHaveLength(4);
  expect(() => firstSightings([...events, [5, 91, 96]])).toThrow('out of order');
  expect(() => firstSightings([...events, [4, 82, 87]])).toThrow('observer clock');
  expect(() => firstSightings([...events, [4, 88, 84]])).toThrow('observer clock');
});

const folder = join(ROOT, 'docs/benchmarks');

test('archived attempts stay separate from scores and retain at most one launch per slot', async () => {
  const raw = await Bun.file(join(folder, 'latency-unscored-2026-12-21.ndjson')).text();
  const attempts = raw
    .trim()
    .split('\n')
    .map((line) => object(JSON.parse(line)));
  let count = 0;
  for (const size of ['wide', 'small']) {
    const report = await readReport(join(folder, `latency-terminal-${size}-2026-12-21.ndjson`));
    const before = ranking(report).results;
    const matching = attempts.filter((t) => t.start === object(report).start);
    const result = sensitivity(report, attempts.toReversed());
    count += result.discarded;
    expect(result.scored).toEqual(before);
    expect(result.discarded).toBe(matching.length);
    expect(result.affected).toBe(2);
    expect(result.used).toBe(result.affected);
    expect(result.first).not.toEqual(result.scored);
    expect(ranking(report).results).toEqual(before);
    if (matching.length === 0) continue;
    const sample = matching[0];
    expect(() => sensitivity(report, [{ ...sample, binary: {} }])).toThrow('terminal build');
    expect(() => sensitivity(report, [{ ...sample, savedAtMs: 1 }])).toThrow('outside');
    const trial = object(sample?.trial);
    const display = { ...object(trial.display), inactiveFrames: 1 };
    const obscured = { ...sample, trial: { ...trial, display } };
    expect(sensitivity(report, [obscured]).first).toEqual(before);
  }
  expect(count).toBe(7);
});
