/**
 * Replay driver.tsx output with the real window. Use --verify for scene digests.
 * The trace measures CPU frame construction, not GPU presentation or input latency.
 */
import { type NativeEvent, spawnNativeHost } from '@mirinjs/metal';

const [binary, file] = Bun.argv.slice(2);
if (!binary || !file) throw new Error('Expected a release Metal host and a driver recording');
const verify = Bun.argv.includes('--verify');
const lines = (await Bun.file(file).text()).trimEnd().split('\n');
const first = lines.shift();
const each = lines.length / 4;
if (!first || !Number.isInteger(each) || each <= 12)
  throw new Error('Expected four runs and warmups');
const protocol = Promise.withResolvers<void>();
const exit = Promise.withResolvers<void>();
type Settled = Extract<NativeEvent, { type: 'settled' }>;
let answer = Promise.withResolvers<Settled>();
const applied: number[] = [];
const frames: number[] = [];
const reused: number[] = [];
let painting = false;
let refused = false;
const host = spawnNativeHost(binary, {
  title: 'Latty · PTY replay',
  width: 1410,
  height: 808,
  env: {
    MIRIN_METAL_CHECK: '1',
    MIRIN_METAL_TRACE: '1',
    ...(verify ? { MIRIN_METAL_TRACE_SCENE: '1', MIRIN_METAL_TRACE_SCENE_GLYPHS: '1' } : {}),
  },
  onStderr(line) {
    if (!line.startsWith('[mirin-metal trace]')) {
      console.error(line);
      return;
    }
    const patch = /patch applied \(\d+ ops\) in ([\d.]+)ms/.exec(line);
    if (patch) {
      applied.push(Number(patch[1]));
      painting = true;
    }
    if (!painting) return;
    const frame = /, frame ([\d.]+)ms, .*? (\d+) reused,/.exec(line);
    if (frame) {
      frames.push(Number(frame[1]));
      reused.push(Number(frame[2]));
      painting = false;
    }
  },
});
host.onExit(() => exit.resolve());
host.onEvent((event) => {
  if (event.type === 'protocol') {
    if (event.textGrid && event.patches === 1 && event.settle) protocol.resolve();
    else protocol.reject(new Error('Host needs textGrid, patches and settle'));
  }
  if (event.type === 'resync') refused = true;
  if (event.type === 'settled') answer.resolve(event);
});
host.onClose(() => {
  protocol.reject(new Error('Host closed'));
  answer.reject(new Error('Host closed during a frame'));
});

async function step(line: string): Promise<string> {
  answer = Promise.withResolvers<Settled>();
  host.send(line);
  host.simulate({ kind: 'settle' });
  const reply = await answer.promise;
  if (refused || !reply.quiet || (verify && !reply.scene))
    throw new Error('Frame failed to settle');
  return reply.scene ?? '';
}

const scenes: string[] = [];
const watchdog = setTimeout(() => {
  host.close();
  throw new Error('Host timed out');
}, 90000);
try {
  await protocol.promise;
  await step(first);
  for (const line of lines) scenes.push(await step(line));
} finally {
  clearTimeout(watchdog);
  host.close();
  await exit.promise;
}
if (frames.length !== lines.length || frames.length !== applied.length)
  throw new Error(
    `Received ${frames.length} frame and ${applied.length} patch traces for ${lines.length} patches`,
  );

function summary(index: number) {
  const start = index * each + 12;
  const end = (index + 1) * each;
  const value = (data: number[], p: number): number =>
    data.slice(start, end).sort((a, b) => a - b)[Math.ceil((end - start) * p) - 1] as number;
  const views = scenes.slice(start, end);
  if (verify && index === 3 && new Set(views).size !== views.length)
    throw new Error('Every streaming screen should be different');
  if (
    verify &&
    index !== 3 &&
    views.length >= 4 &&
    (views[0] === views[1] || views.some((v, i) => v !== views[i % 2]))
  )
    throw new Error(`The two states in workload ${index} did not alternate`);
  return {
    applyMs: value(applied, 0.5),
    frameMs: value(frames, 0.5),
    p95FrameMs: value(frames, 0.95),
    reused: value(reused, 0.5),
    ...(verify
      ? { scenes: new Bun.CryptoHasher('sha256').update(JSON.stringify(views)).digest('hex') }
      : {}),
  };
}
console.log(
  JSON.stringify({
    samples: each - 12,
    cursor: summary(0),
    row: summary(1),
    screen: summary(2),
    stream: summary(3),
  }),
);
