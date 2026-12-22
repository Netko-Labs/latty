/** What latty-engine last said to draw; docs/protocol.md has the wire format. A frame replaces only the rows it carries. */

/**
 * A run of cells drawn alike, from column `x`, `w` cells wide: it is drawn
 * at that column whatever its glyphs' own widths, so an emoji or a CJK
 * character (two cells, a span of its own) never shifts the rest of the row.
 * `fg`/`bg` are `#rrggbb`, or "fg"/"bg" for the terminal's own colors swapped
 * in (inverse video); absent is the default.
 */
export interface Span {
  s: string;
  x: number;
  w: number;
  fg?: string;
  bg?: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  underline?: 'double' | 'curly' | 'dotted' | 'dashed';
  st?: boolean;
  dim?: boolean;
  sel?: boolean;
}

export interface Cursor {
  x: number;
  y: number;
  visible: boolean;
  style: 'block' | 'bar' | 'underline' | 'hollow';
}

/** A command's prompt row in view (the shell integration's marks), and whether the command failed. */
export interface Mark {
  y: number;
  failed: boolean;
}

export interface Frame {
  cols: number;
  rows: number;
  full: boolean;
  /** The terminal's ink and ground as they are now (the app's palette, or a program's OSC 10/11); absent until either is set. */
  ink?: string;
  ground?: string;
  cursor: Cursor;
  lines: { y: number; spans: Span[] }[];
  /** Scrollback: total rows, the view's first row, how many it shows. */
  scroll: [number, number, number];
  /** Something is selected, in view or not. */
  selected: boolean;
  mouse?: 'button' | 'any';
  marks: Mark[];
}

export type EngineMessage =
  | import('./activity.ts').ActivityEvent
  | { t: 'found'; request: number; selected: number; total: number }
  | { t: 'frame'; frame: Frame }
  | { t: 'title'; title: string }
  | { t: 'bell' }
  | { t: 'copied'; text: string }
  | { t: 'exit'; code: number }
  /** In reply to `running`: the foreground program's name ("" when it has none), or null at the shell's prompt. */
  | { t: 'running'; program: string | null }
  /** The shell's folder (OSC 7), and the host it named ("" for none). */
  | { t: 'cwd'; path: string; host: string }
  /** The shell drew a prompt: nothing runs in front of it. */
  | { t: 'prompt' }
  /** A command started, with its command line ("" when the shell didn't send it). */
  | { t: 'command'; command: string }
  /** The command ended, with its status when the shell sent it. */
  | { t: 'done'; code: number | null }
  /** The engine went away without saying the shell exited (engine.ts says this, not latty-engine). */
  | { t: 'gone' };

export interface Screen {
  cols: number;
  rows: number;
  /** One entry per row; an entry's identity changes only when the row does. */
  lines: Span[][];
  cursor: Cursor;
  scroll: [number, number, number];
  /** The terminal's own ink and ground, when it has said them (Frame). */
  ink?: string;
  ground?: string;
  selected: boolean;
  mouse?: 'button' | 'any';
  marks: Mark[];
}

export const EMPTY_SCREEN: Screen = {
  cols: 0,
  rows: 0,
  lines: [],
  cursor: { x: 0, y: 0, visible: false, style: 'block' },
  scroll: [0, 0, 0],
  selected: false,
  marks: [],
};

export { parseEngineLine } from './decode.ts';

/** The screen after a frame: changed rows replaced, the grid resized when its size changed. */
export function applyFrame(screen: Screen, frame: Frame): Screen {
  const resized = frame.cols !== screen.cols || frame.rows !== screen.rows;
  let lines = resized ? Array.from({ length: frame.rows }, (): Span[] => []) : screen.lines;
  for (const { y, spans } of frame.lines) {
    if (y < 0 || y >= frame.rows || sameRow(lines[y], spans)) continue;
    if (lines === screen.lines) lines = lines.slice();
    lines[y] = spans;
  }
  const marks = sameMarks(screen.marks, frame.marks) ? screen.marks : frame.marks;
  const scroll = screen.scroll.every((value, i) => value === frame.scroll[i])
    ? screen.scroll
    : frame.scroll;
  const was = screen.cursor;
  const now = frame.cursor;
  const cursor =
    was.x === now.x && was.y === now.y && was.style === now.style && was.visible === now.visible
      ? was
      : now;
  if (
    lines === screen.lines &&
    marks === screen.marks &&
    scroll === screen.scroll &&
    cursor === screen.cursor &&
    screen.selected === frame.selected &&
    screen.mouse === frame.mouse &&
    screen.ink === frame.ink &&
    screen.ground === frame.ground
  )
    return screen;
  return {
    cols: frame.cols,
    rows: frame.rows,
    lines,
    cursor,
    scroll,
    selected: frame.selected,
    ...(frame.mouse ? { mouse: frame.mouse } : {}),
    marks,
    ...(frame.ink ? { ink: frame.ink } : {}),
    ...(frame.ground ? { ground: frame.ground } : {}),
  };
}

/** A TUI often rewrites an entire rectangle even when only a counter or cursor changed. */
function sameRow(old: readonly Span[] | undefined, next: readonly Span[]): boolean {
  if (!old || old.length !== next.length) return false;
  for (let i = 0; i < next.length; i++) {
    const a = old[i];
    const b = next[i];
    if (
      !a ||
      !b ||
      a.s !== b.s ||
      a.x !== b.x ||
      a.w !== b.w ||
      a.fg !== b.fg ||
      a.bg !== b.bg ||
      a.b !== b.b ||
      a.i !== b.i ||
      a.u !== b.u ||
      a.underline !== b.underline ||
      a.st !== b.st ||
      a.dim !== b.dim ||
      a.sel !== b.sel
    )
      return false;
  }
  return true;
}

function sameMarks(a: readonly Mark[], b: readonly Mark[]): boolean {
  return (
    a.length === b.length &&
    a.every((mark, index) => mark.y === b[index]?.y && mark.failed === b[index]?.failed)
  );
}

/** The grid a pixel area holds, at least 2 × 1. */
export function gridFor(
  width: number,
  height: number,
  cellWidth: number,
  cellHeight: number,
): { cols: number; rows: number } {
  if (cellWidth <= 0 || cellHeight <= 0) return { cols: 80, rows: 24 };
  return {
    cols: Math.max(2, Math.floor(width / cellWidth)),
    rows: Math.max(1, Math.floor(height / cellHeight)),
  };
}

/** The cell under a point in the grid's own pixels, clamped to the grid. */
export function cellAt(
  x: number,
  y: number,
  cellWidth: number,
  cellHeight: number,
  cols: number,
  rows: number,
): { x: number; y: number } {
  const clamp = (n: number, max: number): number => Math.min(Math.max(n, 0), Math.max(max - 1, 0));
  return { x: clamp(Math.floor(x / cellWidth), cols), y: clamp(Math.floor(y / cellHeight), rows) };
}

const clusters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** A flag, an emoji with a variation selector and a ZWJ family are each one cell cluster. */
export function singleCluster(text: string): boolean {
  if (text.length <= 1) return text.length === 1;
  if (/^[ -~]+$/.test(text)) return false;
  return clusters.segment(text).containing(0)?.segment === text;
}

/**
 * What is drawn at column `x` of a row: the span over it and that cell's
 * text (a whole span when it is one character two cells wide), so the
 * cursor can draw the letter under it in the ground's color. Null on an empty cell.
 */
export function cellText(spans: readonly Span[], x: number): { span: Span; text: string } | null {
  const span = spans.find((each) => x >= each.x && x < each.x + each.w);
  if (!span) return null;
  // Only a two-column run can be confused with a two-scalar wide cluster.
  const text =
    span.w === 1 || (span.w === 2 && singleCluster(span.s))
      ? span.s
      : ((span.s.length === span.w ? span.s[x - span.x] : Array.from(span.s)[x - span.x]) ?? '');
  return text.trim() === '' ? null : { span, text };
}

/** Scrolled back: the view isn't on the last row of the scrollback. */
export function scrolledBack(scroll: readonly [number, number, number]): boolean {
  const [total, offset, len] = scroll;
  return offset + len < total;
}
