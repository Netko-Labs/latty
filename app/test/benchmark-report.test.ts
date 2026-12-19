import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { parseArchive } from '../../scripts/bench/terminals/archive.ts';
import { summarize } from '../../scripts/bench/terminals/metrics.ts';
import { data, update } from '../../scripts/bench/terminals/report.ts';

// No GUI or timing thresholds in CI. Recompute the published evidence so a
// stale graph, incomplete set of acknowledgments or changed build is visible.
const docs = join(import.meta.dir, '../../docs');
async function study(name: string) {
  const raw = await Bun.file(join(docs, 'benchmarks', `${name}-2026-12-18.ndjson`)).text();
  return parseArchive(raw);
}

function field(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object' || !Object.hasOwn(value, key))
    throw new Error(`Missing ${key}`);
  return (value as Record<string, unknown>)[key];
}

function build(report: unknown, name: string) {
  return field(field(report, 'builds'), name);
}

test('the terminal comparison is generated from both complete sets of desktop trials', async () => {
  const small = await study('macos');
  const large = await study('wide');
  const html = await Bun.file(join(docs, 'terminals.html')).text();
  expect(update(html, small, large)).toBe(html);
  const first = data(small);
  const second = data(large);
  expect([first.cols, first.rows, second.cols, second.rows]).toEqual([93, 23, 172, 43]);
  const metricsShown = [
    ...html.matchAll(/^\s*\["(\w+)","[^"]+","[^"]+","(?:ms|%|µs|MiB|MiB\/s|ms\/s)"/gm),
  ].map((m) => m[1]);
  expect(metricsShown).toContain('screenWithin');
  expect(metricsShown).toContain('fastWithin');
  expect(metricsShown).toContain('keysMs');
  expect(new Set(metricsShown).size).toBe(metricsShown.length);
  for (const page of [first, second]) {
    expect(page.series.length).toBe(6);
    expect(page.rounds).toBe(6);
    for (const { metrics } of page.series) {
      for (const key of metricsShown) {
        if (!key || !metrics[key]) throw new Error('Chart references a missing metric');
      }
      expect(metrics.keysMs?.[2]).toBe(180);
      expect(metrics.busyMs?.[2]).toBe(180);
      expect(metrics.queryUs?.[2]).toBe(1536);
      expect(metrics.plainMiBs?.[2]).toBe(24);
      expect(metrics.screenMs?.[2]).toBeLessThanOrEqual(720);
      expect(metrics.fastMs?.[2]).toBeLessThanOrEqual(1080);
    }
  }
  const pressure = await study('pressure');
  expect(pressure.trials).toHaveLength(12);
  for (const report of [small, large]) {
    expect(field(report, 'probe')).toBe(build(pressure, 'probe'));
    for (const prop of ['observerSource', 'cpu', 'system', 'kernel', 'arch', 'mode', 'memoryBytes'])
      expect(field(report, prop)).toEqual(field(small, prop));
    for (const name of ['base', 'latty']) {
      const app = build(report, name);
      expect(field(app, 'engine')).toBe(build(pressure, name));
      expect(field(app, 'host')).toBe(field(build(small, name), 'host'));
      expect(field(app, 'driver')).toEqual(field(build(small, 'base'), 'driver'));
      expect(field(app, 'entry')).toBe(field(build(small, 'base'), 'entry'));
    }
    for (const name of ['ghostty', 'alacritty', 'rio', 'wezterm'])
      expect(field(build(report, name), 'executable')).toBe(
        field(build(small, name), 'executable'),
      );
  }
});

test('the exploratory results are independently reproducible records', async () => {
  const preview = summarize(await study('preclip'));
  const warm = summarize(await study('steady'));
  const paced = summarize(await study('pacing'));
  expect(preview.latty?.keysMs?.runs.length).toBe(6);
  expect(paced.base?.fastMs?.n).toBe(700);
  expect(paced.latty?.fastMs?.n).toBe(701);
  for (const name of ['interval', 'interval-wide', 'correction', 'drawables']) {
    const record = summarize(await study(name));
    const rounds = name === 'interval' ? 6 : 4;
    for (const build of ['base', 'latty']) {
      expect(record[build]?.keysMs?.n).toBe(30 * rounds);
      expect(record[build]?.busyMs?.n).toBe(30 * rounds);
      expect(record[build]?.screenMs?.n).toBe(120 * rounds);
    }
  }
  expect(warm.latty?.steadyCpuPerSecond?.runs.length).toBe(2);
});
