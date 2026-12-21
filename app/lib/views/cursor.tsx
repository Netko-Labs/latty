import { SPACE, WEIGHT } from '@dashios/ui';
import { Text, View } from '@mirinjs/metal';
import { contrast } from '../palette.ts';
import { cellText, singleCluster } from '../screen.ts';
import { type ScreenStore, useScreenPart } from '../store.ts';
import { type Cell, color, type Look } from './line.tsx';

/** A bar or underline cursor's thickness. */
const CURSOR_LINE = SPACE.xxs;

/**
 * The cursor on its cell, rosewater: a bar, an underline or a hollow box in its tone; a block in its fill
 * under the letter in white, or under a program's own colours the inverse block, its letter the ground or
 * the ink, whichever reads better, so it is never hidden.
 */
export function TerminalCursor({
  store,
  id,
  cell,
  look,
}: {
  store: ScreenStore;
  id: number;
  cell: Cell;
  look: Look;
}) {
  const { cursor, row } = useScreenPart(
    store,
    id,
    ({ cursor, lines }) => ({
      cursor,
      row: cursor.visible && cursor.style === 'block' ? lines[cursor.y] : undefined,
    }),
    (a, b) => a.cursor === b.cursor && a.row === b.row,
  );
  if (!cursor.visible) return null;
  const under = cursor.style === 'block' ? cellText(row ?? [], cursor.x) : null;
  const wide = under !== null && under.span.w === 2 && singleCluster(under.span.s);
  const behind = under
    ? color(under.span.bg === undefined ? 'bg' : under.span.bg, look, look.ground)
    : look.ground;
  const block = cursor.style === 'block';
  const fill = block ? look.block.fill : look.cursor;
  const letter =
    look.block.letter ?? (contrast(behind, fill) >= contrast(look.ink, fill) ? behind : look.ink);
  const width = cursor.style === 'bar' ? CURSOR_LINE : cell.width * (wide ? 2 : 1);
  return (
    <View
      testID="terminal-cursor"
      style={{
        position: 'absolute',
        left: (wide && under ? under.span.x : cursor.x) * cell.width,
        top:
          cursor.y * cell.height + (cursor.style === 'underline' ? cell.height - CURSOR_LINE : 0),
        width,
        height: cursor.style === 'underline' ? CURSOR_LINE : cell.height,
        alignItems: 'center',
        overflow: 'hidden',
        ...(cursor.style === 'hollow'
          ? { borderWidth: SPACE.px, borderColor: look.cursor }
          : { backgroundColor: fill }),
      }}
    >
      {under && (
        <View style={{ flexShrink: 0, width: width + cell.width * 2, alignItems: 'center' }}>
          <Text
            style={{
              fontFamily: 'monospace',
              fontSize: cell.fontSize,
              lineHeight: cell.height,
              color: letter,
              fontWeight: under.span.b ? WEIGHT.bold : WEIGHT.regular,
              fontStyle: under.span.i ? 'italic' : 'normal',
            }}
          >
            {under.text}
          </Text>
        </View>
      )}
    </View>
  );
}
