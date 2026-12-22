import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { recoveryPairs } from '../../scripts/bench/recovery-pairs.ts';
import { parseArchive } from '../../scripts/bench/terminals/archive.ts';
import { fingerprint } from '../../scripts/bench/terminals/cohort.ts';
import { ROOT } from '../../scripts/bench/terminals/programs.ts';
import { object } from '../../scripts/bench/terminals/validate.ts';

async function inputs(kind: 'recovery' | 'app', grid: 'wide' | 'small') {
  const file = join(ROOT, 'docs/benchmarks', `grouped-${kind}-${grid}-2026-12-20.ndjson`);
  return parseArchive(await Bun.file(file).text());
}

test('the recovery windows repeat both builds and all 28 phases of the same workload', async () => {
  for (const grid of ['wide', 'small'] as const) {
    const report = await inputs('recovery', grid);
    const app = await inputs('app', grid);
    const reference = object(app);
    // Bursts use the ten-bit marker from the capture-free CPU pass.
    // The visual pass needs 13 bits for its longer sequence of IDs.
    const phases = object(object(app.trials[0]).cases);
    const bytes = object(object(phases.load120).data).bytes;
    expect(bytes).toBe(grid === 'wide' ? 20_178_000 : 5_931_600);
    expect(object(object(phases.fast).data).bytes).toBe(grid === 'wide' ? 20_246_400 : 5_996_400);
    const data = recoveryPairs(report);
    expect(report.trials.map((t) => t.program)).toEqual(['aot', 'base', 'base', 'aot']);
    for (const trial of report.trials) {
      expect(trial.build).toEqual(fingerprint(reference, String(trial.program)));
      for (const field of [
        'cols',
        'rows',
        'probe',
        'cpu',
        'kernel',
        'memoryBytes',
        'counterSource',
        'observerSource',
      ]) {
        expect(trial[field]).toEqual(reference[field]);
      }
      expect(reference.system).toBe(`macOS ${String(trial.system)}`);
    }
    for (const name of ['aot', 'base'] as const) {
      const windows = report.trials.filter((run) => run.program === name);
      const result = data[name];
      expect(result).toHaveLength(28);
      expect(result[0]).toMatchObject({ burst: 0, quietSeconds: 0 });
      expect(result[15]).toMatchObject({ burst: 8, quietSeconds: 0 });
      expect(result.at(-1)).toMatchObject({ burst: 8, quietSeconds: 60 });
      for (const [i, sample] of result.entries()) {
        // Read the host by process name. PIDs and process order can differ at each launch.
        let rss = 0,
          hostRss = 0,
          footprint = 0,
          hostFootprint = 0,
          cpu = 0,
          hostCpu = 0;
        for (const run of windows) {
          const step = object(Object.values(object(run.cases))[i]);
          const m = object(step.stats);
          const gui = Array.isArray(run.processes) ? run.processes.indexOf('gui') : -1;
          if (
            gui < 0 ||
            !Array.isArray(m.byProcess) ||
            !Array.isArray(m.rssByProcessMiB) ||
            !Array.isArray(m.footprintByProcessMiB)
          )
            throw new Error('Missing counters');
          const load = i % 2 === 1 && i <= 15;
          if (load)
            expect(object(step.data)).toMatchObject({
              count: 1200,
              hz: 120,
              bytes,
            });
          const duration = load ? 10 : Number(m.elapsedMs) / 1000;
          rss += Number(m.rssMiB);
          hostRss += Number(m.rssByProcessMiB[gui]);
          footprint += m.footprintByProcessMiB.reduce((a: number, x: unknown) => a + Number(x), 0);
          hostFootprint += Number(m.footprintByProcessMiB[gui]);
          cpu += Number(m.cpuMs) / duration;
          hostCpu += Number(m.byProcess[gui]) / duration;
        }
        expect(sample).toMatchObject({
          rss: rss / 2,
          hostRss: hostRss / 2,
          footprint: footprint / 2,
          hostFootprint: hostFootprint / 2,
          cpu: cpu / 2,
          hostCpu: hostCpu / 2,
        });
      }
    }
  }
});

test('reject changed instruments, mismatched builds, overlapping or out-of-order sessions', async () => {
  const sample = await inputs('recovery', 'small');
  const [a, b, c, d] = sample.trials;
  if (!a || !b || !c || !d) throw new Error('Missing session');
  const check = (trials: unknown[]) => () => recoveryPairs({ ...sample, trials });
  expect(check([a, b, c])).toThrow('four ordered');
  expect(check([a, b, d, c])).toThrow('launch order');
  expect(check([a, b, { ...c, start: b.start }, d])).toThrow('Overlapping');
  expect(check([a, b, { ...c, build: d.build }, d])).toThrow('second build');
  expect(check([a, b, c, { ...d, probe: '0'.repeat(64) }])).toThrow('probe');
  expect(check([a, b, c, { ...d, build: { ...object(d.build), host: 'broken' } }])).toThrow(
    'digest',
  );
  expect(check([a, b, c, { ...d, cases: {} }])).toThrow('Incomplete or reordered');
});
