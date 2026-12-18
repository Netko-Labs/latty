/** One store per session. No background tab can wake this window's visible rows. */
import { createStore, type Store, useStore } from '@mirinjs/metal/store';
import { EMPTY_SCREEN, type Screen } from './screen.ts';

type TabStore = Store<{ screen: Screen }>;

export class ScreenStore {
  readonly #tabs = new Map<number, TabStore>();

  tab(id: number): TabStore {
    let tab = this.#tabs.get(id);
    if (!tab) {
      tab = createStore({ screen: EMPTY_SCREEN });
      this.#tabs.set(id, tab);
    }
    return tab;
  }

  get(id: number): Screen {
    return this.#tabs.get(id)?.getState().screen ?? EMPTY_SCREEN;
  }

  update(id: number, change: (screen: Screen) => Screen): void {
    const tab = this.tab(id);
    const before = tab.getState().screen;
    const screen = change(before);
    if (screen !== before) tab.setState({ screen });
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
