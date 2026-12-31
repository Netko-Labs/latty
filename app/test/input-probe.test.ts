/** The input probe through the real engine and PTY, without a window. */
import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INPUTS, inputMode, inputPlan } from '../../scripts/bench/terminals/input-timing.ts';
import { PROBE } from '../../scripts/bench/terminals/programs.ts';

const ENGINE =
  process.env.LATTY_ENGINE ?? join(import.meta.dir, '../../target/release/latty-engine');
const [COLS, ROWS, BITS] = [93, 23, 13];
const BAND = Math.floor(COLS / (BITS + 4));

type Span = { x: number; w: number; bg?: string };

/** The ID in a marker row, or null for any other row. */
function decode(spans: Span[]): number | null {
  const left = Math.floor((COLS - (BITS + 2) * BAND) / 2);
  const colours = Array.from({ length: BITS + 2 }, (_, band) => {
    const x = left + band * BAND;
    return spans.find((span) => span.x <= x && x < span.x + span.w)?.bg;
  });
  if (colours[0] !== '#f62020' || colours.at(-1) !== '#f62020') return null;
  return colours.slice(1, -2).reduce((id, bg) => id * 2 + (bg === '#20f032' ? 1 : 0), 0);
}

/** What the app sends for the input that asks for marker `id`. */
function input(phase: string, id: number) {
  const isOdd = (id % (INPUTS + 1)) % 2 === 1;
  if (phase.startsWith('wheel'))
    return { t: 'mouse', phase: 'wheel', x: 0, y: 0, lines: isOdd ? 3 : -3 };
  if (phase.startsWith('drag')) return { t: 'mouse', phase: 'move', x: isOdd ? 32 : 60, y: 11 };
  return { t: 'key', key: 'a', text: 'a' };
}

test.skipIf(!existsSync(PROBE) || !existsSync(ENGINE))(
  'every phase answers each input with its own marker',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'latty-input-'));
    const mode = inputMode(0);
    const plan = inputPlan(mode) ?? [];
    writeFileSync(join(dir, 'mode'), mode);
    writeFileSync(join(dir, 'grid'), `${COLS}x${ROWS}`);
    const engine = Bun.spawn(
      [ENGINE, '--cols', String(COLS), '--rows', String(ROWS), '--', PROBE, dir],
      { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
    );
    const send = (message: object) => {
      engine.stdin.write(`${JSON.stringify(message)}\n`);
      engine.stdin.flush();
    };
    try {
      const seen: number[] = [];
      for (const phase of plan) writeFileSync(join(dir, `${phase}.go`), '');
      let text = '';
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
            const phase = plan[Math.floor(id / (INPUTS + 1))] ?? '';
            const index = id % (INPUTS + 1);
            if (phase.startsWith('drag') && index === 0)
              send({ t: 'mouse', phase: 'down', x: 46, y: 11 });
            if (phase.startsWith('drag') && index === INPUTS)
              send({ t: 'mouse', phase: 'up', x: 46, y: 11 });
            if (index < INPUTS) send(input(phase, id + 1));
            if (id === plan.length * (INPUTS + 1) - 1) break reading;
          }
        }
      }
      expect(seen).toEqual(Array.from({ length: plan.length * (INPUTS + 1) }, (_, id) => id));
      for (let wait = 0; wait < 100 && !existsSync(join(dir, 'done.json')); wait++)
        await Bun.sleep(10);
      expect(existsSync(join(dir, 'failure.json'))).toBe(false);
      const { backgroundStarts } = await Bun.file(join(dir, 'drag-120.json')).json();
      expect(backgroundStarts.length).toBeGreaterThan(5);
      expect((await Bun.file(join(dir, 'drag-rest.json')).json()).backgroundStarts).toEqual([]);
    } finally {
      writeFileSync(join(dir, 'close.go'), '');
      engine.kill();
      await engine.exited;
      rmSync(dir, { recursive: true, force: true });
    }
  },
  30_000,
);
