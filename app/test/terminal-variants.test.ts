import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readReport } from '../../scripts/bench/terminals/archive.ts';
import { binary } from '../../scripts/bench/terminals/cohort.ts';
import { median, summarize } from '../../scripts/bench/terminals/metrics.ts';
import { ROOT } from '../../scripts/bench/terminals/programs.ts';
import { ranking } from '../../scripts/bench/terminals/rank.ts';
import { object } from '../../scripts/bench/terminals/validate.ts';

// Check the archived evidence. These tests don't run a terminal or require
// the machine running CI to meet a timing threshold.
async function pair(name: string, changed: 'host' | 'engine', reversed = false) {
  const input = object(
    await readReport(join(ROOT, 'docs/benchmarks', `${name}-2026-12-20.ndjson`)),
  );
  expect(input.names).toEqual(reversed ? ['aot', 'base'] : ['base', 'aot']);
  expect(input.mode).toBe('steady load120 resources long-visual');
  const base = binary(input, 'base');
  const next = binary(input, 'aot');
  expect(next[changed]).not.toEqual(base[changed]);
  expect(next).toEqual({ ...base, [changed]: next[changed] });
  const report = ranking(input);
  expect(report).toMatchObject({ hz: 120, sent: 4800, rounds: 4 });
  const counts = ['base', 'aot'].map((id) => {
    const row = report.results.find((item) => item.program === id);
    if (!row) throw new Error('Missing measured build');
    return row.seen;
  });
  return { input, counts };
}

test('the eight live Rust pairs swap only the host and reuse the same app and probe at both sizes', async () => {
  let latest: unknown;
  for (const [grid, counts, costs] of [
    ['wide', [9509, 9441], ['260.8', '207.1']],
    ['small', [9518, 9554], ['236.0', '228.5']],
  ] as const) {
    const file = (label: string) =>
      readReport(join(ROOT, 'docs/benchmarks', `${label}-${grid}-2026-12-20.ndjson`));
    const input = object(await file('live-rust'));
    const full = object(await file('grouped-app'));
    const before = binary(input, 'base');
    const after = binary(input, 'aot');
    expect(before).toEqual({ ...binary(full, 'aot'), host: binary(full, 'base').host });
    expect(after).toEqual({ ...before, host: after.host });
    expect(after.host).not.toBe(before.host);
    latest ??= after.host;
    expect(after.host).toBe(latest);
    for (const field of [
      'names',
      'mode',
      'cpu',
      'memoryBytes',
      'system',
      'kernel',
      'arch',
      'rows',
      'cols',
      'probe',
      'counterSource',
      'observerSource',
    ])
      expect(input[field]).toEqual(full[field]);
    const report = ranking(input);
    expect(report).toMatchObject({ hz: 120, rounds: 8, sent: 9600 });
    const measured = summarize(input);
    for (const [index, id] of ['base', 'aot'].entries()) {
      const cost = measured[id]?.load120GuiCpuPerSecond;
      expect(cost?.runs).toHaveLength(8);
      expect(cost?.median.toFixed(1)).toBe(costs[index]);
      expect(report.results.find((r) => r.program === id)?.seen).toBe(counts[index]);
    }
  }
});

test('the live cursor trials change only the host and include every scheduled write', async () => {
  const moving = await pair('moving-cursor', 'host');
  const styled = await pair('styled-rows', 'host');
  expect(moving.input.probe).not.toBe(styled.input.probe);
  expect(moving.counts).toEqual([4769, 4731]);
  expect(styled.counts).toEqual([4775, 4757]);
  for (const [data, bytes, cost] of [
    [moving.input, 20_264_400, [251.7, 218.4]],
    [styled.input, 20_718_000, [244.8, 199.8]],
  ] as const) {
    if (!Array.isArray(data.trials)) throw new Error('Missing cursor trials');
    const cases = object(object(data.trials[0]).cases);
    expect(object(object(cases.fast).data).bytes).toBe(bytes);
    const summary = summarize(data);
    expect(
      ['base', 'aot'].map((key) => {
        const host = summary[key]?.load120GuiCpuPerSecond;
        if (!host || host.runs.length !== 4) throw new Error('Missing CPU samples');
        return Number(host.median.toFixed(1));
      }),
    ).toEqual([...cost]);
  }
});

test('drawable limits change only the renderer and preserve the controls in both orders', async () => {
  for (const [size, counts, dynamic] of [
    ['wide', [9497, 9469], [4755, 4705]],
    ['small', [9531, 9543], [4787, 4776]],
  ] as const) {
    const first = await pair(`drawable-count-${size}`, 'host');
    const second = await pair(`drawable-count-reversed-${size}`, 'host', true);
    const adaptive = await pair(`adaptive-${size}`, 'host');
    expect(first.input.builds).toEqual(second.input.builds);
    expect(first.counts.map((v, i) => v + (second.counts[i] ?? 0))).toEqual([...counts]);
    expect(adaptive.counts).toEqual([...dynamic]);
    expect(binary(first.input, 'base')).toEqual(binary(adaptive.input, 'base'));
    expect(binary(first.input, 'aot').host).not.toBe(binary(adaptive.input, 'aot').host);
    for (const k of ['observerSource', 'counterSource', 'probe', 'cols', 'rows']) {
      expect(first.input[k]).toEqual(second.input[k]);
      expect(first.input[k]).toEqual(adaptive.input[k]);
    }
  }
});

test('the repeat changes the opening order and keeps both engines fixed', async () => {
  const wins = { delay: 0, cost: 0 };
  for (const [size, totals, cpu] of [
    ['wide', [9550, 9531], [196.5, 208.0]],
    ['small', [9533, 9525], [224.8, 226.9]],
  ] as const) {
    const a = await pair(`clock-${size}`, 'engine');
    const b = await pair(`clock-reversed-${size}`, 'engine', true);
    for (const k of ['builds', 'observerSource', 'counterSource', 'probe', 'cpu', 'system'])
      expect(a.input[k]).toEqual(b.input[k]);
    expect(a.counts.map((n, i) => n + (b.counts[i] ?? 0))).toEqual([...totals]);
    const results = [a, b].map(({ input }) => summarize(input));
    const samples = (id: string, key: string) => {
      const values = results.flatMap((r) => r[id]?.[key]?.runs ?? []);
      expect(values).toHaveLength(8);
      return values;
    };
    const costs = ['base', 'aot'].map((id) => median(samples(id, 'load120GuiCpuPerSecond')));
    expect(costs.map((n) => Number(n.toFixed(1)))).toEqual([...cpu]);
    for (const key of ['fastMs', 'load120GuiCpuPerSecond']) {
      const before = samples('base', key);
      const after = samples('aot', key);
      const target = key === 'fastMs' ? 'delay' : 'cost';
      wins[target] += after.filter((value, i) => value < (before[i] ?? 0)).length;
    }
  }
  expect(wins).toEqual({ delay: 14, cost: 5 });
});
