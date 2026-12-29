/** The stream probe through the real engine and PTY, without a window. */
import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROBE } from '../../scripts/bench/terminals/programs.ts';
import { STREAM_FRAMES } from '../../scripts/bench/terminals/stream-timing.ts';
import { COLS, canProbe, decode, ENGINE, ROWS } from './probe.ts';

test.skipIf(!canProbe)(
  'the stream keeps its rate while a scroll and a drag reach the program',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'latty-stream-'));
    writeFileSync(join(dir, 'mode'), 'stream scroll,drag');
    writeFileSync(join(dir, 'grid'), `${COLS}x${ROWS}`);
    for (const phase of ['scroll', 'drag']) writeFileSync(join(dir, `${phase}.go`), '');
    const engine = Bun.spawn(
      [ENGINE, '--cols', String(COLS), '--rows', String(ROWS), '--', PROBE, dir],
      { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
    );
    const send = (message: object) => {
      engine.stdin.write(`${JSON.stringify(message)}\n`);
      engine.stdin.flush();
    };
    const seen: number[] = [];
    let sent = 0;
    // A trackpad moves by parts of a line, as the app reports it.
    const post = setInterval(() => {
      const id = seen.at(-1);
      if (id === undefined || id % STREAM_FRAMES > STREAM_FRAMES - 60) return;
      sent++;
      const isForward = sent % 100 < 50;
      if (id < STREAM_FRAMES)
        send({ t: 'mouse', phase: 'wheel', x: 0, y: 0, lines: isForward ? 0.4 : -0.4 });
      else send({ t: 'mouse', phase: 'move', x: 20 + (sent % 50), y: 11 });
    }, 9);
    try {
      let [text, isDown] = ['', false];
      const decoder = new TextDecoder();
      reading: for await (const chunk of engine.stdout) {
        text += decoder.decode(chunk, { stream: true });
        const lines = text.split('\n');
        text = lines.pop() ?? '';
        for (const line of lines) {
          const message = JSON.parse(line);
          for (const row of message.t === 'frame' ? message.lines : []) {
            const id = decode(row.spans);
            if (id === null || id === seen.at(-1)) continue;
            seen.push(id);
            if (id >= STREAM_FRAMES && !isDown) {
              isDown = true;
              send({ t: 'mouse', phase: 'down', x: 20, y: 11 });
            }
            if (id === 2 * STREAM_FRAMES - 1) break reading;
          }
        }
      }
      expect(seen).toEqual(seen.toSorted((a, b) => a - b));
      expect(seen.length).toBeGreaterThan(1.8 * STREAM_FRAMES);
      for (let wait = 0; wait < 100 && !existsSync(join(dir, 'done.json')); wait++)
        await Bun.sleep(10);
      expect(existsSync(join(dir, 'failure.json'))).toBe(false);
      const scroll = await Bun.file(join(dir, 'scroll.json')).json();
      const drag = await Bun.file(join(dir, 'drag.json')).json();
      expect(scroll).toMatchObject({ first: 0, drag: 0 });
      expect(scroll.wheel).toBeGreaterThan(50);
      expect(drag).toMatchObject({ first: STREAM_FRAMES, wheel: 0 });
      expect(drag.drag).toBeGreaterThan(50);
      expect(drag.starts).toHaveLength(STREAM_FRAMES);
    } finally {
      clearInterval(post);
      writeFileSync(join(dir, 'close.go'), '');
      engine.kill();
      await engine.exited;
      rmSync(dir, { recursive: true, force: true });
    }
  },
  30_000,
);
