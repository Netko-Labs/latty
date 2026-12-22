/**
 * Compare the current view fallback and grid, then replay one grid recording on
 * two release hosts. Verification with glyph traces is separate from timing.
 *
 * bun scripts/bench/compare.ts <reference-host> <current-host> [rounds] [samples]
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Workload, workloads } from './frames.ts';

const [reference, current, count = '4', size = '60'] = Bun.argv.slice(2);
const rounds = Number(count);
const samples = Number(size);
if (!reference || !current || !Number.isSafeInteger(rounds) || rounds < 1)
  throw new Error('Expected two Metal host binaries and a positive round count');
// Every workload starts from the initial state when its predecessor ends on an even sample.
if (!Number.isSafeInteger(samples) || samples < 4 || samples % 2)
  throw new Error('Expected an even sample count of at least four');

type Timing = Record<Workload, Record<string, number>>;
type Driver = Timing & { digest: string; mount: number };
type Verified = Record<Workload, { scenes: string }>;

async function run<T>(script: string, ...args: string[]): Promise<T> {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, script), ...args], {
    stdout: 'pipe',
    stderr: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const output = await new Response(child.stdout).text();
  if ((await child.exited) !== 0) throw new Error(`${script} failed`);
  return JSON.parse(output);
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const right = values[mid] as number;
  return values.length % 2 ? right : (right + (values[mid - 1] as number)) / 2;
}

function summarize(results: Timing[]) {
  return Object.fromEntries(
    workloads.map((workload) => {
      const metrics = Object.keys(results[0]?.[workload] ?? {});
      const entries = metrics.map((name) => {
        const values = results.map((row) => row[workload][name] as number);
        if (!values.every(Number.isFinite)) throw new Error(`Missing ${workload}.${name}`);
        return [name, median(values)];
      });
      return [workload, Object.fromEntries(entries)];
    }),
  );
}

const scratch = await mkdtemp(join(tmpdir(), 'latty-bench-'));
const grid = join(scratch, 'grid.jsonl');
const views = join(scratch, 'views.jsonl');
try {
  const driver: Record<string, Driver[]> = { grid: [], views: [] };
  let digest: string | undefined;
  for (let round = 0; round < rounds; round++) {
    const order = round % 2 ? ['grid', 'views'] : ['views', 'grid'];
    for (const mode of order) {
      const args = mode === 'views' ? [views, '--views'] : [grid];
      const result = await run<Driver>('driver.tsx', size, ...args);
      digest ??= result.digest;
      if (!digest || result.digest !== digest) throw new Error('Different PTY captures');
      driver[mode]?.push(result);
    }
  }

  const before = await run<Verified>('native.ts', reference, grid, '--verify');
  const after = await run<Verified>('native.ts', current, grid, '--verify');
  for (const name of workloads) {
    if (!before[name].scenes || before[name].scenes !== after[name].scenes)
      throw new Error(`Different native scenes for ${name}`);
  }

  const plans = [
    { label: 'views', host: reference, wire: views, results: [] as Timing[] },
    { label: 'gridReference', host: reference, wire: grid, results: [] as Timing[] },
    { label: 'gridCurrent', host: current, wire: grid, results: [] as Timing[] },
  ];
  for (let round = 0; round < rounds; round++) {
    for (const plan of round % 2 ? [...plans].reverse() : plans) {
      plan.results.push(await run<Timing>('native.ts', plan.host, plan.wire));
    }
  }
  const report = {
    rounds,
    samples,
    digest,
    verifiedScenes: samples * workloads.length,
    driver: Object.fromEntries(
      Object.entries(driver).map(([mode, runs]) => [
        mode,
        { mount: median(runs.map((r) => r.mount)), ...summarize(runs) },
      ]),
    ),
    native: Object.fromEntries(plans.map((plan) => [plan.label, summarize(plan.results)])),
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(scratch, { recursive: true, force: true });
}
