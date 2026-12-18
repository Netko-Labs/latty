import type { NativeTransport } from '@mirinjs/metal';
import { createStore, type Store, useStore } from '@mirinjs/metal/store';
import { createContext, type ReactNode, useContext } from 'react';

/** A silent or older host takes the view-based rows. A late announcement switches the open grid. */
export const NativeGrid = createContext(false);

const Active = createContext(true);

export function useWindowActive(): boolean {
  return useContext(Active);
}

type Capabilities = { textGrid: boolean; active: boolean };

export function gridSupport(host: NativeTransport): Store<Capabilities> {
  const support = createStore({ textGrid: false, active: true });
  host.onEvent((event) => {
    if (event.type === 'active') support.setState({ active: event.active });
    if (event.type === 'protocol') support.setState({ textGrid: event.textGrid === true });
  });
  return support;
}

export function GridSupport({
  support,
  children,
}: {
  support: Store<Capabilities>;
  children: ReactNode;
}) {
  const enabled = useStore(support, (state) => state.textGrid);
  const active = useStore(support, (state) => state.active);
  return (
    <Active.Provider value={active}>
      <NativeGrid.Provider value={enabled}>{children}</NativeGrid.Provider>
    </Active.Provider>
  );
}
