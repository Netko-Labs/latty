/** Drive the real Rust host at 120 Hz independently of the terminal engine.
 * bun scripts/bench/host.ts /absolute/path/to/mirin-metal-host grid.jsonl
 * Standard output contains one complete trial. The recorder never posts keys.
 */
import { dlopen } from 'bun:ffi';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnNativeHost } from '@mirinjs/metal';
import { digest } from './terminals/builds.ts';
import {
  buildMeter,
  buildObserver,
  counterSource,
  observerSource,
} from './terminals/instruments.ts';
import { median, p95 } from './terminals/metrics.ts';
import { delivered, rate, recording, twoFramesMs, writes } from './terminals/playback.ts';
import { cost, guiPid, parsePs } from './terminals/processes.ts';
import { resourceSample } from './terminals/usage.ts';
import { object, positive } from './terminals/validate.ts';

const [hostPath, file] = Bun.argv.slice(2);
if (process.platform !== 'darwin' || !hostPath || !file)
  throw new Error('Expected macOS, a release host and driver.tsx grid recording');
const binary = resolve(hostPath);
const observer = buildObserver();
const meter = buildMeter();
const sources = {
  binary: await digest(binary),
  recording: await digest(file),
  observer: await digest(observerSource),
  counter: await digest(counterSource),
};
const { mount, setup, frames } = recording(await Bun.file(file).text());
// Use the observer's clock. Wait on absolute deadlines without polling the
// CPU or carrying an oversleep to later writes. No native pointers cross FFI.
const { mach_absolute_time: now, mach_wait_until: wait } = dlopen('/usr/lib/libSystem.B.dylib', {
  mach_absolute_time: { args: [], returns: 'u64' },
  mach_wait_until: { args: ['u64'], returns: 'i32' },
}).symbols;
const timestamp = new Date().toISOString();
const dir = mkdtempSync(join(tmpdir(), 'latty-host-'));
const protocol = Promise.withResolvers<void>();
const closed = Promise.withResolvers<void>();
const host = spawnNativeHost(binary, {
  title: 'Latty · host playback',
  width: 1410,
  height: 808,
});
let failed: string | undefined;
host.onEvent((e) => {
  if (e.type === 'resync') failed = 'Host refused a patch';
  if (e.type === 'protocol') {
    if (e.textGrid && e.patches === 1) protocol.resolve();
    else protocol.reject(new Error('Host needs textGrid and patches'));
  }
});
host.onClose(() => {
  failed = 'Playback host closed';
  protocol.reject(new Error('Host closed before protocol negotiation'));
  closed.resolve();
});
const group = () => {
  const ps = Bun.spawnSync(['/bin/ps', '-axww', '-o', 'pid=,ppid=,time=,rss=,comm=']);
  if (!ps.success) throw new Error('Cannot identify the playback host');
  return parsePs(ps.stdout.toString()).filter((p) => p.ppid === process.pid);
};
let capture: Bun.Subprocess | undefined;
async function replay(ratio: number) {
  const starts: number[] = [];
  const missed: number[] = [];
  const origin = now();
  const tick = 1e9 / (rate * ratio);
  for (const [i, frame] of frames.entries()) {
    if (failed) throw new Error(failed);
    const deadline = origin + BigInt(Math.round((i + 1) * tick));
    if (now() < deadline) {
      if (wait(deadline) !== 0) throw new Error('Playback sleep interrupted');
    }
    const start = now();
    starts.push(Number(start));
    if (Number(start - deadline) >= tick) missed.push(i);
    host.send(frame);
    // The transport flushes a pipe. Give its event loop a turn between writes.
    await Bun.sleep(0);
  }
  await Bun.sleep(140);
  return { origin: Number(origin), starts, missed };
}

const watchdog = setTimeout(() => protocol.reject(new Error('Missing protocol')), 10000);
try {
  await protocol.promise;
  clearTimeout(watchdog);
  host.send(mount);
  for (const patch of setup) {
    host.send(patch);
    await Bun.sleep(0);
  }
  await Bun.sleep(500);
  const pid = guiPid(group(), binary, process.pid);
  const sample = () => {
    const active = group().filter((p) => p.pid === pid);
    if (active.length !== 1) throw new Error('Playback host is missing');
    return resourceSample(active, meter);
  };
  const focus = (action: string) => {
    if (!Bun.spawnSync([observer, String(pid), action], { stderr: 'inherit' }).success)
      throw new Error('Host playback requires a foreground window');
  };
  focus('--activate');
  await Bun.sleep(1000);
  capture = Bun.spawn([observer, String(pid), '--playback', dir, '800'], { stderr: 'inherit' });
  const ready = join(dir, 'observing');
  const until = performance.now() + 10000;
  while (!existsSync(ready)) {
    if (capture.exitCode !== null || capture.signalCode || performance.now() >= until)
      throw new Error('Window observer did not start');
    await Bun.sleep(10);
  }
  const ratio = positive(await Bun.file(ready).json());
  await Bun.sleep(200);
  const visual = await replay(ratio);
  writeFileSync(join(dir, 'finish'), '');
  if ((await capture.exited) !== 0) throw new Error('Playback observation failed');
  const display: unknown = await Bun.file(join(dir, 'display.json')).json();
  const trace = delivered(display, visual.starts);
  if (object(display).ratio !== ratio) throw new Error('The observer clock changed');
  const delays = trace.filter((n) => n !== null);
  // Repeat the same writes for process counters without capture running.
  await Bun.sleep(500);
  focus('--check-active');
  const before = sample();
  const start = performance.now();
  const cpu = await replay(ratio);
  const stats = cost(before, sample(), performance.now() - start);
  focus('--check-active');
  if (failed) throw new Error(failed);
  console.log(
    JSON.stringify({
      sources,
      start: timestamp,
      bun: Bun.version,
      system: Bun.spawnSync(['/usr/bin/sw_vers', '-productVersion']).stdout.toString().trim(),
      cpuModel: Bun.spawnSync(['/usr/sbin/sysctl', '-n', 'machdep.cpu.brand_string'])
        .stdout.toString()
        .trim(),
      writes,
      rate,
      visible: delays.length,
      deadlineMs: twoFramesMs,
      withinTwoFrames: delays.filter((d) => d <= twoFramesMs).length,
      medianMs: median(delays),
      p95Ms: p95(delays),
      cpuMsPerSecond: (stats.cpuMs * rate) / writes,
      visual,
      display,
      cpu,
      stats,
    }),
  );
} finally {
  clearTimeout(watchdog);
  if (capture && capture.exitCode === null && !capture.signalCode) {
    capture.kill();
    await capture.exited;
  }
  host.close();
  await closed.promise;
  rmSync(dir, { recursive: true, force: true });
}
