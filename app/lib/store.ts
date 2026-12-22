/** One store per session. No background tab can wake this window's visible rows. */
import { createStore, type Store, useStore } from '@mirinjs/metal/store';
import { EMPTY_SCREEN, type Screen, type Span } from './screen.ts';

export interface RowBand {
  start: number;
  lines: Span[][];
  dense: boolean;
  grouped: boolean;
}

type Snapshot = { screen: Screen; bands: RowBand[] };
type TabStore = Store<Snapshot>;

// Keep ordinary edits independent. Two dense changes in the same part
// of the screen can use one TextGrid. The first sparse update splits only
// that band, so it replaces at most eight rows even on a very tall screen.
const BAND = 8;

function regroup(previous: RowBand[], lines: Span[][]): RowBand[] {
  const next: RowBand[] = [];
  for (let start = 0; start < lines.length; start += BAND) {
    const old = previous[next.length];
    const count = Math.min(BAND, lines.length - start);
    let changed = 0;
    for (let i = 0; i < count; i++) {
      if (old?.lines[i] !== lines[start + i]) changed++;
    }
    if (old && !changed && old.lines.length === count) {
      next.push(old);
    } else {
      const dense = old?.lines.length === count && count > 1 && changed * 4 >= count * 3;
      next.push({
        start,
        lines: lines.slice(start, start + count),
        dense,
        grouped: dense && old.dense,
      });
    }
  }
  return next;
}

export class ScreenStore {
  readonly #tabs = new Map<number, TabStore>();

  tab(id: number): TabStore {
    let tab = this.#tabs.get(id);
    if (!tab) {
      tab = createStore<Snapshot>({ screen: EMPTY_SCREEN, bands: [] });
      this.#tabs.set(id, tab);
    }
    return tab;
  }

  get(id: number): Screen {
    return this.#tabs.get(id)?.getState().screen ?? EMPTY_SCREEN;
  }

  update(id: number, change: (screen: Screen) => Screen): void {
    const tab = this.tab(id);
    const { screen: before, bands } = tab.getState();
    const screen = change(before);
    if (screen !== before) {
      tab.setState({
        screen,
        bands: before.lines === screen.lines ? bands : regroup(bands, screen.lines),
      });
    }
  }

  delete(id: number): void {
    this.#tabs.delete(id);
  }

  subscribe(id: number, listener: () => void): () => void {
    return this.tab(id).subscribe(listener);
  }
}

export function useScreenPart<T>(
  store: ScreenStore,
  id: number,
  part: (screen: Screen) => T,
  equal: (a: T, b: T) => boolean = Object.is,
): T {
  return useStore(store.tab(id), ({ screen }) => part(screen), equal);
}
