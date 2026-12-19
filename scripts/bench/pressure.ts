/** Control responsiveness and memory during a sustained PTY flood.
 * bun scripts/bench/pressure.ts <previous-engine> <candidate-engine> [rounds]
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { LineBuffer } from '../../app/lib/lines.ts';
import { parseEngineLine } from '../../app/lib/screen.ts';
import { digest } from './terminals/builds.ts';
import { median, p95 } from './terminals/metrics.ts';
import { PROBE } from './terminals/programs.ts';

const [, , ref, current, n = '6'] = Bun.argv;
const rounds = Number(n);
if (!ref || !current || !Number.isInteger(rounds) || rounds < 1 || rounds > 24)
  throw new Error('Expected reference and candidate engine paths and 1-24 rounds');
const engines = { base: resolve(ref), latty: resolve(current) };

async function run(engine: string, mode: 'flood' | 'paste') {
  const dir = mkdtempSync(join(tmpdir(), 'latty-pressure-'));
  const file = (name: string) => join(dir, name);
  writeFileSync(file('mode'), mode);
  writeFileSync(file('grid'), '93x23');
  const child = Bun.spawn([engine, '--cols', '93', '--rows', '23', '--', PROBE, dir], {
    env: { HOME: dir, PATH: '/usr/bin:/bin', SHELL: '/bin/sh', LANG: 'en_US.UTF-8' },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), 20000);
  const lines = new LineBuffer();
  const samples: number[] = [];
  let sent: number | undefined;
  let active = false;
  let closed = false;
  let complete = false;
  function send(value: object) {
    child.stdin.write(`${JSON.stringify(value)}\n`);
    return child.stdin.flush();
  }
  try {
    for await (const chunk of child.stdout) {
      for (const line of lines.push(chunk)) {
        const received = performance.now();
        const item = parseEngineLine(line);
        if (!item) throw new Error('Unexpected engine message');
        if (item.t === 'title' && item.title === 'ready') {
          if (mode === 'paste') {
            await send({ t: 'paste', text: 'abcd1234'.repeat(256 * 1024) });
            await send({ t: 'key', key: 'z', text: 'z' });
          } else {
            active = true;
            await send({ t: 'key', key: 'a', text: 'a' });
          }
        } else if (item.t === 'running' && sent !== undefined) {
          samples.push(received - sent);
          sent = undefined;
          if (complete) writeFileSync(file('close.go'), '');
        } else if (item.t === 'frame' && active && sent === undefined) {
          sent = performance.now();
          await send({ t: 'running' });
        } else if (item.t === 'title' && item.title === 'complete') {
          active = false;
          complete = true;
          if (sent === undefined) writeFileSync(file('close.go'), '');
        } else if (item.t === 'exit') {
          closed = item.code === 0;
        }
      }
    }
    if (await Bun.file(file('failure.json')).exists())
      throw new Error(await Bun.file(file('failure.json')).text());
    if ((await child.exited) !== 0 || !closed || !complete)
      throw new Error('Engine exited before completing the test');
    const { bytes, ns } = await Bun.file(file('result.json')).json();
    if (!Number.isSafeInteger(bytes) || bytes <= 0) throw new Error('Bad byte count');
    if (mode === 'paste') {
      if (bytes !== 2 * 1024 * 1024) throw new Error('Incomplete paste');
      return { bytes };
    }
    const usage = child.resourceUsage();
    if (!usage || !Number.isSafeInteger(ns) || ns <= 0 || !samples.length || sent !== undefined)
      throw new Error('Incomplete pressure samples');
    return {
      bytes,
      ns,
      rate: (bytes * 1e9) / 1048576 / ns,
      peakMiB: usage.maxRSS / (process.platform === 'darwin' ? 1048576 : 1024),
      queries: samples.length,
      medianMs: median(samples),
      p95Ms: p95(samples),
      ms: samples,
    };
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await child.exited;
    rmSync(dir, { recursive: true, force: true });
  }
}
const builds = {
  base: await digest(engines.base),
  latty: await digest(engines.latty),
  probe: await digest(PROBE),
};
const start = new Date().toISOString();
const trials = [];
for (let i = 0; i < rounds; i++) {
  const names = Object.keys(engines) as (keyof typeof engines)[];
  for (const name of i % 2 ? names.reverse() : names) {
    const data = await run(engines[name], 'flood');
    trials.push({ program: name, round: i + 1, ...data });
  }
}
const paste = await run(engines.latty, 'paste');
console.log(
  JSON.stringify({
    start,
    finish: new Date().toISOString(),
    builds,
    system: process.platform,
    arch: process.arch,
    bun: Bun.version,
    rounds,
    trials,
    paste,
  }),
);
