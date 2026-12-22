import { join } from 'node:path';
import { engineBinary } from '../../app/lib/engine.ts';
import { applyFrame, EMPTY_SCREEN, type Frame, parseEngineLine } from '../../app/lib/screen.ts';

import { digits } from './paint.ts';

/** Record a real 172×43 PTY at rest, independent of the engine's frame boundaries. */
async function capture(pass: number, mixed: boolean): Promise<Frame> {
  const engine = engineBinary();
  if (!engine) throw new Error('Build latty-engine first');
  const child = Bun.spawn(
    [
      engine,
      '--row-templates',
      '--cols',
      '172',
      '--rows',
      '43',
      '--',
      process.execPath,
      join(import.meta.dir, 'paint.ts'),
      String(pass),
      ...(mixed ? ['--mixed'] : []),
    ],
    { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
  );
  const timer = setTimeout(() => child.kill(), 10000);
  try {
    let screen = EMPTY_SCREEN;
    let exited = false;
    const lines = await new Response(child.stdout).text();
    for (const line of lines.trimEnd().split('\n')) {
      const message = parseEngineLine(line);
      if (!message) throw new Error('Unreadable engine output');
      if (message.t === 'frame') screen = applyFrame(screen, message.frame);
      if (message.t === 'exit') exited = message.code === 0;
    }
    if (
      (await child.exited) !== 0 ||
      !exited ||
      screen.cols !== 172 ||
      screen.rows !== 43 ||
      !screen.lines.every((line) =>
        line.some((span) => span.s === '界' && span.x === (mixed ? 166 : 168)),
      )
    ) {
      throw new Error('The fixture did not reach every row');
    }
    return { ...screen, full: true, lines: screen.lines.map((spans, y) => ({ y, spans })) };
  } finally {
    clearTimeout(timer);
    void child.stdin.end();
  }
}

export const workloads = ['cursor', 'row', 'screen', 'stream'] as const;
export type Workload = (typeof workloads)[number];

export async function captureFrames(mixed = false): Promise<[Frame, Frame]> {
  return [await capture(0, mixed), await capture(1, mixed)];
}

/** Reuse the captured span styles with new values on every row. This deliberately
 * misses the shaped-line cache even on display after a long warmup. */
function varying(frame: Frame, pass: number, mixed: boolean) {
  return frame.lines.map(({ y, spans }) => ({
    y,
    spans: spans.map((span, column) => {
      if (mixed ? span.x >= 168 || span.s === '界' : column >= 28) return span;
      const value = digits(y, mixed ? span.x / 8 : column, pass + 2, mixed);
      return { ...span, s: `│${value} ` };
    }),
  }));
}

/** A moving caret, a last-row replacement, a redraw or a continuously changing screen. */
export function wire(frame: Frame, mode: Workload, pass: number, mixed = false): string {
  const lines =
    mode === 'cursor'
      ? []
      : mode === 'row'
        ? frame.lines.slice(-1)
        : mode === 'stream'
          ? varying(frame, pass, mixed)
          : frame.lines;
  const cursor = { ...frame.cursor, visible: true, x: mode === 'cursor' ? 1 + (pass % 2) : 170 };
  return JSON.stringify({
    t: 'frame',
    ...frame,
    lines,
    cursor,
    full: mode === 'screen' || mode === 'stream',
  });
}
