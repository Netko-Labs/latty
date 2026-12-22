/**
 * The tab in front: its grid of rows (line.tsx), drawn on the terminal's
 * ground, and what sits over it. The margin on the left holds each
 * command's mark from the shell integration: red for a command that failed
 * (its Light tone by day, its Dark tone by night), and for any of them a
 * press selects its output. The cursor is rosewater, the letter under
 * a block cursor in the ground's colour.
 * A thin bar on the right edge shows where the view is while it is scrolled
 * back; the grid's size shows for a moment while the window is resized; the
 * bell flashes the grid's edge in its ink. A tab whose engine went away
 * takes no typing and draws no cursor; the window's notice says so.
 *
 * Grid chrome, rows and cursor subscribe to their parts of the screen independently.
 */

import { SPACE, useColors, useDark } from '@dashios/ui';
import { type Bounds, type KeyDownInfo, type PointerInfo, View } from '@mirinjs/metal';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type MouseInput, MouseRoute } from '../mouse.ts';
import type { TerminalPalette } from '../palette.ts';
import { cellAt, type Screen, scrolledBack } from '../screen.ts';
import { type ScreenStore, useScreenPart } from '../store.ts';
import { TerminalCursor } from './cursor.tsx';
import { GRID_TOP, MARGIN } from './grid-measures.ts';
import { SizeNote } from './grid-notes.tsx';
import { type Cell, lookFor } from './line.tsx';
import { Marks, ScrollBar } from './margins.tsx';
import { Rows } from './rows.tsx';

/** Two presses this close (ms) and this near (cells) count as a double click. */
const MULTI_CLICK_MS = 400;
/** How long the grid's size shows after the window stops resizing (ms). */
const SIZE_SHOWN_MS = 1000;
/** How long the bell lights the grid's edge (ms), and how wide. */
const BELL_MS = 150;
const BELL_EDGE = SPACE.xxs;

export interface GridProps {
  store: ScreenStore;
  gridFocus?: number;
  /** The tab in front. */
  id: number;
  cell: Cell;
  palette: TerminalPalette;
  /** Bumped when the bell rings in this tab: the edge flashes. */
  bells: number;
  /** The engine went away: no cursor (the window's notice says so; Return starts a new shell, view.tsx). */
  lost: boolean;
  onKeyDown(key: KeyDownInfo): void;
  /** The pointer on a cell: press (with the click count), drag, release. */
  onSelect(
    phase: Exclude<PointerInfo['phase'], 'hover'>,
    x: number,
    y: number,
    clicks: number,
  ): void;
  onWheel(dy: number): void;
  onMouse?(input: MouseInput): void;
  /** A press on the mark on view row `y`: select that command's output. */
  onMark(y: number): void;
  onContextMenu(x: number, y: number): void;
  onLayout(bounds: Bounds): void;
}

function gridFacts({ cols, rows, ink, ground, marks, scroll, mouse }: Screen) {
  return { cols, rows, ink, ground, marks, scroll, mouse };
}

function sameFacts(a: ReturnType<typeof gridFacts>, b: ReturnType<typeof gridFacts>): boolean {
  return (
    a.cols === b.cols &&
    a.mouse === b.mouse &&
    a.rows === b.rows &&
    a.ink === b.ink &&
    a.ground === b.ground &&
    a.marks === b.marks &&
    a.scroll === b.scroll
  );
}

export function Grid({
  store,
  gridFocus = 0,
  id,
  cell,
  palette,
  bells,
  lost,
  onKeyDown,
  onSelect,
  onWheel,
  onMouse,
  onMark,
  onContextMenu,
  onLayout,
}: GridProps) {
  const colors = useColors();
  const screen = useScreenPart(store, id, gridFacts, sameFacts);
  // Selected letters are white on the accent's deep tone by night.
  const selectionInk = useDark() ? colors.onSelection : null;
  // One object while nothing it is made of changes, so the rows' memo holds.
  const look = useMemo(
    () => lookFor(palette, colors.textSelection, screen.ink, screen.ground, selectionInk),
    [palette, colors.textSelection, screen.ink, screen.ground, selectionInk],
  );
  const grid = useRef<Bounds | null>(null);
  const [mouse] = useState(() => new MouseRoute());
  const lastPress = useRef({ at: 0, x: -1, y: -1, clicks: 0 });
  const size = useShownSize(screen.cols, screen.rows);
  const flashing = useFlash(bells);

  const onPointer = (event: PointerInfo): void => {
    const bounds = event.bounds ?? grid.current;
    if (!bounds) return;
    const position = { x: event.x - bounds.x, y: event.y - bounds.y };
    const routed = mouse.pointer(screen.mouse, event, position, cell);
    if (routed !== 'select') {
      if (routed) onMouse?.(routed);
      return;
    }
    if (event.phase === 'hover') return;
    const at = cellAt(position.x, position.y, cell.width, cell.height, screen.cols, screen.rows);
    let clicks = 1;
    if (event.phase === 'down') {
      const last = lastPress.current;
      const now = Date.now();
      clicks =
        now - last.at < MULTI_CLICK_MS && Math.abs(last.x - at.x) <= 1 && last.y === at.y
          ? Math.min(last.clicks + 1, 3)
          : 1;
      lastPress.current = { at: now, x: at.x, y: at.y, clicks };
    }
    onSelect(event.phase, at.x, at.y, clicks);
  };

  return (
    <View
      testID="terminal-ground"
      style={{
        flex: 1,
        backgroundColor: look.ground,
        paddingLeft: MARGIN,
        paddingRight: MARGIN,
        paddingTop: GRID_TOP,
        paddingBottom: GRID_TOP,
        position: 'relative',
      }}
      onContextMenu={(event) => onContextMenu(event.x, event.y)}
    >
      <Marks
        screen={screen}
        cell={cell}
        failed={colors.error}
        hover={colors.separator}
        onMark={onMark}
      />
      <View
        testID="terminal-viewport"
        style={{ flex: 1, position: 'relative', overflow: 'hidden' }}
        onLayout={(bounds) => {
          grid.current = bounds;
          onLayout(bounds);
        }}
      >
        <Rows store={store} id={id} cell={cell} look={look} columns={screen.cols} />
        {/* A lost shell takes no typing: no cursor invites it. */}
        {!lost && <TerminalCursor store={store} id={id} cell={cell} look={look} />}
        {/* Mounting a raw key target restores the keyboard after a menu or search.
            Keep it a sibling so focus changes leave the grid and cursor mounted. */}
        <View
          key={gridFocus}
          testID="terminal-grid"
          style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
          onKeyDown={onKeyDown}
          pointerHover={!!screen.mouse}
          onWheel={(wheel) => {
            if (screen.mouse && onMouse) onMouse(mouse.wheel(wheel.dy));
            else onWheel(wheel.dy);
          }}
          onPointer={onPointer}
        />
      </View>
      {scrolledBack(screen.scroll) && (
        <ScrollBar
          scroll={screen.scroll}
          track={screen.rows * cell.height}
          color={colors.textMuted}
        />
      )}
      {size !== null && <SizeNote size={size} />}
      {flashing && (
        <View
          testID="terminal-bell"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            borderWidth: BELL_EDGE,
            borderColor: look.ink,
          }}
        />
      )}
    </View>
  );
}

/** The grid's size ("96×26") for a moment after it changes, not when it first appears. */
function useShownSize(cols: number, rows: number): string | null {
  const [shown, setShown] = useState<string | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (cols === 0) return;
    if (first.current) {
      first.current = false;
      return;
    }
    setShown(`${cols}×${rows}`);
    const timer = setTimeout(() => setShown(null), SIZE_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [cols, rows]);
  return shown;
}

/** True for a moment after `bells` changes. */
function useFlash(bells: number): boolean {
  const [on, setOn] = useState(false);
  const first = useRef(bells);
  useEffect(() => {
    if (bells === first.current) return;
    setOn(true);
    const timer = setTimeout(() => setOn(false), BELL_MS);
    return () => clearTimeout(timer);
  }, [bells]);
  return on;
}
