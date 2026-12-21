import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { parseRecovery, recoveryRows } from '../../scripts/bench/recovery.ts';
import { readReport } from '../../scripts/bench/terminals/archive.ts';
import { median, summarize } from '../../scripts/bench/terminals/metrics.ts';
import { ROOT } from '../../scripts/bench/terminals/programs.ts';
import { evidence, published, updateResources } from '../../scripts/bench/terminals/resources.ts';
import { object, positive } from '../../scripts/bench/terminals/validate.ts';

const dir = join(ROOT, 'docs/benchmarks');
const recovery = async () =>
  parseRecovery(await Bun.file(join(dir, 'recovery-2026-12-19.ndjson')).text());
const record = async (name: string, extension = 'json') =>
  object(await readReport(join(dir, `${name}-2026-12-19.${extension}`)));

test('the interactive evidence is generated from all the completed benchmark launches', async () => {
  const inputs = await published();
  const page = await Bun.file(join(dir, 'resources.html')).text();
  expect(updateResources(page, inputs, true)).toBe(page);
  const local = updateResources(page, inputs, false);
  expect(local).not.toContain('id="recovery"');
  expect(updateResources(local, inputs, true)).toBe(page);
  const studies = evidence(inputs);
  expect(studies.map((r) => [r.cols, r.rows, r.rounds])).toEqual([
    [172, 43, 4],
    [93, 23, 4],
    [172, 43, 6],
    [93, 23, 6],
  ]);
  for (const item of studies) {
    const runs = positive(item.rounds);
    for (const build of item.series) {
      expect(build.phases).toHaveLength(4);
      for (const costs of build.phases) {
        expect(costs.runs).toHaveLength(runs);
        expect(costs.total).toHaveLength(item.detailed ? 3 : 2);
        expect(costs.parts).toHaveLength(item.detailed ? 3 : 0);
        for (const [field, value] of costs.total.entries()) {
          const samples = costs.runs.map((launch) => positive(launch[field], true));
          expect(median(samples)).toBeCloseTo(value, 3);
        }
      }
      for (const [index, stream] of build.delivery.entries()) {
        const markers = stream.runs.flat();
        expect(markers).toHaveLength((index === 0 ? 180 : 120) * runs);
        const observed = markers.filter((ms) => ms !== null);
        expect(observed.length).toBe(stream.observed);
        expect(observed.filter((ms) => ms <= 1000 / 60).length).toBe(stream.within);
        expect(observed.filter((ms) => ms <= 1000 / 120).length).toBe(stream.first);
        const gaps = stream.runs.flatMap((row) =>
          row
            .map((ms) => (ms === null ? 'x' : ' '))
            .join('')
            .split(' ')
            .map((part) => part.length),
        );
        expect(Math.max(...gaps)).toBe(stream.gap);
        expect(stream.cpuPerSeen).toBeGreaterThan(0);
        expect(median(observed)).toBeCloseTo(positive(stream.ms[0]), 3);
      }
    }
  }
});

test('independent CPU and memory reports cannot silently mix devices or executables', async () => {
  const inputs = await published();
  const first = object(inputs[0]);
  first.probe = 'different';
  expect(() => evidence(inputs)).toThrow(/probe/);
  const next = await published();
  const build = object(object(object(next[1]).builds).prior);
  build.host = 'different';
  expect(() => evidence(next)).toThrow(/prior/);
  expect(() => evidence(next.slice(0, 2))).toThrow();
  const otherSize = await published();
  object(object(object(otherSize[0]).builds).aot).bounds = { width: 800, height: 400 };
  expect(() => evidence(otherSize)).toThrow(/Latty window/);
});

test('the small-window repeat uses the original counters, binaries and workload', async () => {
  const first = await record('cost-small', 'ndjson');
  const repeat = await record('repeat-small', 'ndjson');
  expect(repeat.rounds).toBe(8);
  expect(repeat.names).toEqual(['prior', 'aot']);
  for (const key of [
    'cpu',
    'arch',
    'system',
    'cols',
    'rows',
    'probe',
    'mode',
    'counterSource',
    'observerSource',
  ])
    expect(repeat[key]).toEqual(first[key]);
  const summary = summarize(repeat);
  for (const key of ['prior', 'aot']) {
    expect(object(repeat.builds)[key]).toEqual(object(first.builds)[key]);
    for (const name of ['steadyCpuPerSecond', 'load120CpuPerSecond', 'endFootprintMiB'])
      expect(summary[key]?.[name]?.n).toBe(8);
  }
});

test('the same binaries drive the PTY, hidden-tab and 240-scene comparisons', async () => {
  const pipeline = await record('pipeline', 'ndjson');
  const runs = pipeline.trials;
  if (!Array.isArray(runs)) throw new Error('Missing engine samples');
  const report = await record('cost-wide', 'ndjson');
  const pressure = await record('pressure', 'ndjson');
  const builds = object(pipeline.builds);
  for (const [key, name] of [
    ['baseline', 'base'],
    ['latest', 'latty'],
  ] as const) {
    const release = object(builds[key]);
    const desktop = object(object(report.builds)[name]);
    for (const field of ['host', 'driver', 'engine'])
      expect(desktop[field]).toEqual(release[field]);
    expect(object(pressure.builds)[name]).toBe(release.engine);
    const samples = runs.map(object).filter((trial) => trial.build === key);
    expect(samples).toHaveLength(6);
    for (const sample of samples) {
      for (const row of ['row', 'plain', 'styled', ...(key === 'latest' ? ['templates'] : [])]) {
        const time = object(sample[row]);
        expect(positive(time.p50Us)).toBeLessThanOrEqual(positive(time.p95Us));
        expect(time.rows).toBe(row === 'row' ? 1 : 43);
      }
    }
    const state = object(object(pipeline.visibility)[key]);
    const visible = object(state.visible);
    const hidden = object(state.hidden);
    expect(visible.frames).toBe(60);
    expect(hidden.frames).toBe(0);
    expect(hidden.bytes).toBe(0);
    expect(hidden.progress).toBe(60);
    expect(hidden.digest).toBe(visible.digest);
  }
  const visible = (key: string) => object(object(object(pipeline.visibility)[key]).visible);
  expect(visible('baseline').digest).toBe(visible('latest').digest);
  const mac = await record('mac-replay');
  const linux = await record('wayland-replay');
  expect(mac.verifiedScenes).toBe(240);
  expect(linux.verifiedScenes).toBe(240);
  expect(mac.digest).toBe(linux.digest);
  for (const key of ['general', 'direct']) {
    const result = object(object(pipeline.parser)[key]);
    expect(result.bytes).toBe(70728);
    expect(positive(result.p50Us)).toBeLessThanOrEqual(positive(result.p95Us));
  }
  expect(object(pressure.builds).probe).toBe(report.probe);
  expect(pressure.trials).toHaveLength(12);
  expect(object(pressure.paste).bytes).toBe(2 * 1024 * 1024);
});

test('the recovery runs use the same probe, process counters and screen load for a full minute of rest', async () => {
  const { original, compiled } = await recovery();
  const main = await record('cost-wide', 'ndjson');
  for (const key of [
    'system',
    'kernel',
    'cpu',
    'arch',
    'memoryBytes',
    'probe',
    'counterSource',
    'observerSource',
    'cols',
    'rows',
  ])
    expect(compiled[key]).toEqual(original[key]);
  expect(original.program).toBe('prior');
  expect(compiled.program).toBe('aot');
  for (const key of ['prior', 'aot']) {
    const build = object(key === 'prior' ? original.build : compiled.build);
    const desktop = object(object(main.builds)[key]);
    expect(build.engine).toEqual(desktop.engine);
    if (key === 'prior') {
      for (const field of ['host', 'driver', 'executable'])
        expect(build[field]).toEqual(desktop[field]);
    } else {
      expect(build.compiled).toBe(true);
    }
  }
  for (const run of [original, compiled]) {
    const rows = recoveryRows(run);
    expect(rows).toHaveLength(28);
    expect(rows.filter((r) => r.burst && !r.quietSeconds)).toHaveLength(8);
    expect(rows.filter((r) => r.burst === 8).map((r) => r.quietSeconds)).toEqual(
      Array.from({ length: 13 }, (_, i) => i * 5),
    );
    const steps = object(run.cases);
    for (const key of Object.keys(steps).filter((k) => k.endsWith('-load120'))) {
      expect(object(object(steps[key]).data).bytes).toBe(20178000);
    }
  }
});

test('a partial recovery run, missed rate or missing process cannot look like memory savings', async () => {
  const { compiled: run } = await recovery();
  const cases = object(run.cases);
  expect(() => recoveryRows({ ...run, processes: ['gui', 'driver'] })).toThrow('engine');
  const data = object(object(cases['3-load120']).data);
  data.ns = 11e9;
  expect(() => recoveryRows(run)).toThrow('burst');
  data.ns = 10e9;
  const rest = object(object(cases['27-rest']).stats);
  rest.elapsedMs = 4500;
  expect(() => recoveryRows(run)).toThrow('length');
  rest.elapsedMs = 5000;
  rest.rssMiB = 0.2;
  expect(() => recoveryRows(run)).toThrow('counters');
  delete cases['27-rest'];
  expect(() => recoveryRows(run)).toThrow('Incomplete');
});
