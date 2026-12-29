/** Run the benchmark's probe through the real engine and PTY, without a window. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROBE } from '../../scripts/bench/terminals/programs.ts';

export const ENGINE =
  process.env.LATTY_ENGINE ?? join(import.meta.dir, '../../target/release/latty-engine');
export const [COLS, ROWS] = [93, 23];
const BITS = 13;
const BAND = Math.floor(COLS / (BITS + 4));

type Span = { x: number; w: number; bg?: string };

/** The ID in a marker row, or null for any other row. */
export function decode(spans: Span[]): number | null {
  const left = Math.floor((COLS - (BITS + 2) * BAND) / 2);
  const colours = Array.from({ length: BITS + 2 }, (_, band) => {
    const x = left + band * BAND;
    return spans.find((span) => span.x <= x && x < span.x + span.w)?.bg;
  });
  if (colours[0] !== '#f62020' || colours.at(-1) !== '#f62020') return null;
  return colours.slice(1, -2).reduce((id, bg) => id * 2 + (bg === '#20f032' ? 1 : 0), 0);
}

export const canProbe = existsSync(PROBE) && existsSync(ENGINE);
