import { OPACITY, pill, SPACE } from '@dashios/ui';
import { View } from '@mirinjs/metal';
import type { Screen } from '../screen.ts';
import { GRID_TOP, MARGIN } from './grid-measures.ts';
import type { Cell } from './line.tsx';

/** A failed command's mark: 3 px wide, inset 2 px from its row's top and bottom. */
const MARK_WIDTH = 3;
const MARK_INSET = SPACE.xxs;
/** The scrollback bar: its width, its least height, and its room from the edge. */
const SCROLL_BAR = { width: SPACE.xs, least: SPACE.page, inset: SPACE.xxs } as const;

/**
 * The marks in the margin: a failed command's in ume; any of them, pressed,
 * selects its command's output. Each is a hit area the margin's width and a
 * row tall, washed under the pointer edge to edge: not a drawn button.
 */
export function Marks({
  screen,
  cell,
  failed,
  hover,
  onMark,
}: {
  screen: Pick<Screen, 'marks'>;
  cell: Cell;
  failed: string;
  hover: string;
  onMark(y: number): void;
}) {
  return (
    <>
      {screen.marks.map((mark) => (
        <View
          key={mark.y}
          testID={`terminal-mark-${mark.y}`}
          accessibilityRole="button"
          accessibilityLabel={
            mark.failed ? 'Select a failed command’s output' : 'Select a command’s output'
          }
          onPress={() => onMark(mark.y)}
          style={{
            position: 'absolute',
            left: 0,
            top: GRID_TOP + mark.y * cell.height,
            width: MARGIN,
            height: cell.height,
            alignItems: 'center',
            justifyContent: 'center',
            hoverBackgroundColor: hover,
          }}
        >
          {mark.failed && (
            <View
              style={{
                width: MARK_WIDTH,
                height: cell.height - MARK_INSET * 2,
                borderRadius: pill(MARK_WIDTH),
                backgroundColor: failed,
              }}
            />
          )}
        </View>
      ))}
    </>
  );
}

/** Where the view is in the scrollback (`track` px tall): a thin bar at the right edge, only while scrolled back. */
export function ScrollBar({
  scroll,
  track,
  color: ink,
}: {
  scroll: readonly [number, number, number];
  track: number;
  color: string;
}) {
  const [total, offset, len] = scroll;
  if (total <= 0 || track <= 0) return null;
  const height = Math.max((len / total) * track, SCROLL_BAR.least);
  const top = Math.min((offset / total) * track, track - height);
  return (
    <View
      testID="terminal-scrollbar"
      style={{
        position: 'absolute',
        right: SCROLL_BAR.inset,
        top: GRID_TOP + top,
        width: SCROLL_BAR.width,
        height,
        borderRadius: pill(SCROLL_BAR.width),
        backgroundColor: ink,
        opacity: OPACITY.half,
      }}
    />
  );
}
