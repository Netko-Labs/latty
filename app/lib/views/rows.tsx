import { memo, useContext } from 'react';
import { NativeGrid } from '../../platform/index.ts';
import { type ScreenStore, useScreenPart } from '../store.ts';
import { type Cell, Line, type Look } from './line.tsx';

interface RowsProps {
  store: ScreenStore;
  id: number;
  cell: Cell;
  look: Look;
  columns: number;
}

/** The row list sleeps during cursor movement. One changed row sends one text grid. */
export const Rows = memo(function Rows({ store, id, cell, look, columns }: RowsProps) {
  const native = useContext(NativeGrid);
  const lines = useScreenPart(store, id, (screen) => screen.lines);
  return lines.map((spans, y) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place on the screen.
    <Line key={y} spans={spans} columns={columns} look={look} cell={cell} native={native} />
  ));
});
