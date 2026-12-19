/** NODE_ENV=production bun scripts/bench/driver.tsx [samples] [optional wire file] [--views] [--mixed] */
import { type NativeTransport, render } from '@mirinjs/metal';
import { DARK_TERMINAL } from '../../app/lib/palette.ts';
import { applyFrame, parseEngineLine } from '../../app/lib/screen.ts';
import { ScreenStore } from '../../app/lib/store.ts';
import { Grid } from '../../app/lib/views/grid.tsx';
import { GridSupport, gridSupport } from '../../app/platform/index.ts';
import { captureFrames, type Workload, wire, workloads } from './frames.ts';

if (process.env.NODE_ENV !== 'production') throw new Error('Run with NODE_ENV=production');
const views = Bun.argv.includes('--views');
const mixed = Bun.argv.includes('--mixed');
const [count, file] = Bun.argv
  .slice(2)
  .filter((value) => value !== '--views' && value !== '--mixed');
const samples = Number(count ?? 80);
if (!Number.isSafeInteger(samples) || samples < 1) throw new Error('Expected a sample count');
const frames = await captureFrames(mixed);
const store = new ScreenStore();
store.update(1, (screen) => applyFrame(screen, frames[0]));
const quiet = (): void => {};
let pending = Promise.withResolvers<{ at: number; line: string }>();
const trace: string[] = [];
let sent = 0;
const host: NativeTransport = {
  send(line) {
    const at = Bun.nanoseconds();
    sent++;
    if (file) trace.push(line);
    pending.resolve({ at, line });
  },
  onEvent(listener) {
    listener({ type: 'protocol', nodeId: 'root', patches: 1, textGrid: !views });
  },
  onClose: quiet,
  simulate: quiet,
  close: quiet,
};
const root = render(
  <GridSupport support={gridSupport(host)}>
    <Grid
      store={store}
      id={1}
      palette={DARK_TERMINAL}
      cell={{ width: 8, height: 18, fontSize: 13 }}
      bells={0}
      lost={false}
      onKeyDown={quiet}
      onSelect={quiet}
      onWheel={quiet}
      onMark={quiet}
      onContextMenu={quiet}
      onLayout={quiet}
    />
  </GridSupport>,
  host,
);
const timer = setTimeout(() => {
  throw new Error('No commit from the driver');
}, 60000);

function percentile(data: number[], fraction: number): number {
  return data.sort((a, b) => a - b)[Math.ceil(data.length * fraction) - 1] as number;
}

async function measure(mode: Workload) {
  const cases = [wire(frames[1], mode, 1), wire(frames[0], mode, 0)] as const;
  const elapsed: number[] = [];
  const sizes: number[] = [];
  const patches: number[] = [];
  const warmups = 12;
  for (let i = 0; i < samples + warmups; i++) {
    const value = mode === 'stream' ? wire(frames[0], mode, i, mixed) : cases[i % 2 === 0 ? 0 : 1];
    const before = sent;
    pending = Promise.withResolvers();
    const start = Bun.nanoseconds();
    const message = parseEngineLine(value);
    if (message?.t !== 'frame') throw new Error('Frame refused');
    store.update(1, (screen) => applyFrame(screen, message.frame));
    const { at, line } = await pending.promise;
    const parsed: unknown = JSON.parse(line);
    if (
      sent !== before + 1 ||
      !parsed ||
      typeof parsed !== 'object' ||
      !('patch' in parsed) ||
      !Array.isArray(parsed.patch)
    ) {
      throw new Error('Expected a single patch commit');
    }
    if (i < warmups) continue;
    elapsed.push((at - start) / 1000);
    sizes.push(Buffer.byteLength(line));
    patches.push(parsed.patch.length);
  }
  return {
    p50Us: percentile(elapsed, 0.5),
    p95Us: percentile(elapsed, 0.95),
    bytes: percentile(sizes, 0.5),
    ops: percentile(patches, 0.5),
  };
}

try {
  const mount = (await pending.promise).line;
  const modes = {};
  for (const mode of workloads) Object.assign(modes, { [mode]: await measure(mode) });
  if (file) await Bun.write(file, `${trace.join('\n')}\n`);
  const digest = new Bun.CryptoHasher('sha256').update(JSON.stringify(frames)).digest('hex');
  console.log(
    JSON.stringify({ samples, digest, views, mount: Buffer.byteLength(mount), ...modes }),
  );
} finally {
  clearTimeout(timer);
  root.unmount();
}
