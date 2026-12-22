import { View } from '@mirinjs/metal';
import { useStore } from '@mirinjs/metal/store';
import { memo, useContext } from 'react';
import { NativeGrid } from '../../platform/index.ts';
import type { RowBand, ScreenStore } from '../store.ts';
import { type Cell, Line, type Look } from './line.tsx';

interface GridStyle {
  cell: Cell;
  look: Look;
  columns: number;
}

interface RowsProps extends GridStyle {
  store: ScreenStore;
  id: number;
}

const Band = memo(function Band({
  band,
  native,
  columns,
  cell,
  look,
}: GridStyle & { band: RowBand; native: boolean }) {
  const { start, lines } = band;
  const group = native && band.grouped ? lines : undefined;
  // Keep the first grid's identity across a split or join.
  const children = [];
  for (const [offset, spans] of lines.entries()) {
    children.push(
      <Line
        key={start + offset}
        spans={spans}
        group={group}
        columns={columns}
        look={look}
        cell={cell}
        native={native}
      />,
    );
    if (group) break;
  }
  // A stable view lets Sumi retain the band's layout and drawing.
  if (!native) return children;
  return <View style={{ height: lines.length * cell.height, flexShrink: 0 }}>{children}</View>;
});

/** Cursor motion does not wake the row list. */
export const Rows = memo(function Rows({ store, id, cell, look, columns }: RowsProps) {
  const native = useContext(NativeGrid);
  const bands = useStore(store.tab(id), (state) => state.bands);
  return bands.map((band) => (
    <Band key={band.start} band={band} native={native} columns={columns} cell={cell} look={look} />
  ));
});
