import { decodeActivity, plain } from './activity.ts';
import type { Cursor, EngineMessage, Frame, Mark, Span } from './screen.ts';

const CURSOR_STYLES = new Set(['block', 'bar', 'underline', 'hollow']);
const HEX = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cellIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 65535;
}

function validColor(value: unknown): value is string {
  return typeof value === 'string' && (value === 'fg' || value === 'bg' || HEX.test(value));
}

/** A span; `at` is the column after the previous one, for an older engine that sent no `x` and `w` (one cell a character). */
function parseSpan(value: unknown, at: number): Span | null {
  if (!isRecord(value) || typeof value.s !== 'string') return null;
  const x = value.x === undefined ? at : value.x;
  const w = value.w === undefined ? Array.from(value.s).length : value.w;
  if (!cellIndex(x) || !cellIndex(w) || w === 0) return null;
  const span: Span = { s: value.s, x, w };
  if (validColor(value.fg)) span.fg = value.fg;
  if (validColor(value.bg)) span.bg = value.bg;
  if (value.b === true) span.b = true;
  if (value.i === true) span.i = true;
  if (value.u === true) span.u = true;
  if (
    span.u &&
    (value.underline === 'double' ||
      value.underline === 'curly' ||
      value.underline === 'dotted' ||
      value.underline === 'dashed')
  )
    span.underline = value.underline;
  if (value.st === true) span.st = true;
  if (value.dim === true) span.dim = true;
  if (value.sel === true) span.sel = true;
  return span;
}

function parseSpans(values: unknown[], columns: number): Span[] {
  const spans: Span[] = [];
  for (const value of values) {
    const last = spans[spans.length - 1];
    const span = parseSpan(value, last ? last.x + last.w : 0);
    if (span && span.x + span.w <= columns) spans.push(span);
  }
  return spans;
}

/** A reference can only name an earlier complete row in this frame.
 * Keep unchanged spans and replace only the strings that differ. */
function copyTexts(source: Span[] | undefined, texts: unknown): Span[] | null {
  if (!source || !Array.isArray(texts) || texts.length !== source.length) return null;
  const spans = new Array<Span>(source.length);
  for (let i = 0; i < source.length; i++) {
    const s = texts[i];
    const span = source[i];
    if (!span || typeof s !== 'string') return null;
    spans[i] = span.s === s ? span : { ...span, s };
  }
  return spans;
}

function parseMarks(value: unknown): Mark[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((mark) =>
    isRecord(mark) && cellIndex(mark.y) ? [{ y: mark.y, failed: mark.failed === true }] : [],
  );
}

function parseFrame(value: Record<string, unknown>): Frame | null {
  const { cols, rows, full, cursor, lines, scroll } = value;
  if (
    !cellIndex(cols) ||
    !cellIndex(rows) ||
    cols === 0 ||
    rows === 0 ||
    !isRecord(cursor) ||
    !Array.isArray(lines)
  )
    return null;
  const style =
    typeof cursor.style === 'string' && CURSOR_STYLES.has(cursor.style)
      ? (cursor.style as Cursor['style'])
      : 'block';
  const parsedLines: Frame['lines'] = [];
  const templates: Span[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const line: unknown = lines[i];
    if (!isRecord(line) || !cellIndex(line.y) || line.y >= rows) continue;
    if (Array.isArray(line.spans)) {
      const spans = parseSpans(line.spans, cols);
      if (spans.length === line.spans.length) templates[i] = spans;
      parsedLines.push({ y: line.y, spans });
    } else if (cellIndex(line.like) && line.like < i) {
      const spans = copyTexts(templates[line.like], line.texts);
      if (spans) parsedLines.push({ y: line.y, spans });
    }
  }
  const [top, shown, total]: unknown[] = Array.isArray(scroll) && scroll.length === 3 ? scroll : [];
  const bar: [number, number, number] =
    typeof top === 'number' &&
    typeof shown === 'number' &&
    typeof total === 'number' &&
    [top, shown, total].every((n) => Number.isSafeInteger(n) && n >= 0)
      ? [top, shown, total]
      : [0, 0, 0];
  return {
    cols,
    rows,
    full: full === true,
    ...(typeof value.ink === 'string' && HEX.test(value.ink) ? { ink: value.ink } : {}),
    ...(typeof value.ground === 'string' && HEX.test(value.ground) ? { ground: value.ground } : {}),
    cursor: {
      x: cellIndex(cursor.x) && cursor.x < cols ? cursor.x : 0,
      y: cellIndex(cursor.y) && cursor.y < rows ? cursor.y : 0,
      visible: cursor.visible === true,
      style,
    },
    lines: parsedLines,
    scroll: bar,
    selected: value.selected === true,
    ...(value.mouse === 'button' || value.mouse === 'any' ? { mouse: value.mouse } : {}),
    marks: parseMarks(value.marks),
  };
}

/** One line from latty-engine, or null if it isn't one it would send. */
export function parseEngineLine(line: string): EngineMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  switch (value.t) {
    case 'frame': {
      const frame = parseFrame(value);
      return frame ? { t: 'frame', frame } : null;
    }
    case 'title':
      return typeof value.title === 'string' ? { t: 'title', title: plain(value.title) } : null;
    case 'notice':
    case 'status':
    case 'progress':
      return decodeActivity(value);
    case 'found': {
      const { request, selected, total } = value;
      if (
        typeof request !== 'number' ||
        !Number.isInteger(request) ||
        request < 0 ||
        request > 0xffffffff ||
        typeof selected !== 'number' ||
        !Number.isSafeInteger(selected) ||
        selected < 0 ||
        typeof total !== 'number' ||
        !Number.isSafeInteger(total) ||
        total < selected ||
        (selected === 0 && total !== 0)
      )
        return null;
      return { t: 'found', request, selected, total };
    }
    case 'bell':
      return { t: 'bell' };
    case 'copied':
      return typeof value.text === 'string' ? { t: 'copied', text: value.text } : null;
    case 'exit':
      return typeof value.code === 'number' ? { t: 'exit', code: value.code } : null;
    case 'running':
      return value.program === null || typeof value.program === 'string'
        ? { t: 'running', program: value.program }
        : null;
    case 'cwd':
      return typeof value.path === 'string'
        ? { t: 'cwd', path: value.path, host: typeof value.host === 'string' ? value.host : '' }
        : null;
    case 'prompt':
      return { t: 'prompt' };
    case 'command':
      return { t: 'command', command: typeof value.command === 'string' ? value.command : '' };
    case 'done':
      return { t: 'done', code: typeof value.code === 'number' ? value.code : null };
    default:
      return null;
  }
}
