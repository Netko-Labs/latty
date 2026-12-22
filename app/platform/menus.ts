import type {
  ApplicationMenu,
  ApplicationMenuItem,
  DesktopServices,
  KeyDownInfo,
} from '@mirinjs/metal';
import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { chordMatches, nativeShortcut } from './chords.ts';
import type { Flavor, MenuSpec } from './types.ts';

const QUIT_ID = 'quit';

export interface MenuHost {
  appName: string;
  flavor: Flavor;
  desktop: DesktopServices | undefined;
  /** Quit was chosen in the application menu. */
  quit(): void;
}

export const MenuHostContext = createContext<MenuHost | null>(null);

export function enabledIds(menus: readonly MenuSpec[]): ReadonlySet<string> {
  return new Set(
    menus.flatMap((menu) =>
      menu.items.flatMap((row) =>
        row.type !== 'separator' && row.enabled !== false ? [row.id] : [],
      ),
    ),
  );
}

export function nativeMenus(appName: string, menus: readonly MenuSpec[]): ApplicationMenu[] {
  const quit: ApplicationMenuItem = {
    type: 'command',
    id: QUIT_ID,
    label: `Quit ${appName}`,
    shortcut: 'Cmd+Q',
  };
  return [
    { label: appName, items: [quit] },
    ...menus.map((menu) => ({
      label: menu.title,
      items: menu.items.map(
        (row): ApplicationMenuItem =>
          row.type === 'separator'
            ? { type: 'separator' }
            : {
                type: 'command',
                id: row.id,
                label: row.label,
                shortcut: row.chord && nativeShortcut(row.chord),
                checked: row.checked,
                disabled: row.enabled === false,
              },
      ),
    })),
  ];
}

/** The row a pressed key is the chord of, and whether it can be chosen now. */
export function chordRow(
  menus: readonly MenuSpec[],
  key: KeyDownInfo,
): { id: string; enabled: boolean } | undefined {
  for (const menu of menus) {
    for (const row of menu.items) {
      if (row.type !== 'separator' && row.chord && chordMatches(key, row.chord))
        return { id: row.id, enabled: row.enabled !== false };
    }
  }
  return undefined;
}

/**
 * Shows `menus` where the platform has a menu bar and gives back the window's
 * own key handler: true when the key was a row's chord, chosen or not.
 * Match keys that reach Latty even on a Dashi session without a global menu.
 */
export function useAppMenus(
  menus: readonly MenuSpec[],
  onSelect: (id: string) => void,
): (key: KeyDownInfo) => boolean {
  const host = useContext(MenuHostContext);
  const latest = useRef({ menus, onSelect });
  latest.current = { menus, onSelect };
  const said = JSON.stringify(menus);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `said` is what the menus say.
  useLayoutEffect(() => {
    if (host?.flavor !== 'macos') return;
    // In a passive effect, a fast shortcut meets the old menu and is lost.
    void host.desktop
      ?.setApplicationMenu(nativeMenus(host.appName, latest.current.menus))
      .catch(() => {});
  }, [host, said]);
  useLayoutEffect(
    () =>
      host?.desktop?.onApplicationMenu((id) => {
        if (id === QUIT_ID) host.quit();
        else latest.current.onSelect(id);
      }),
    [host],
  );
  return (key) => {
    if (!host) return false;
    const row = chordRow(latest.current.menus, key);
    if (row?.enabled) latest.current.onSelect(row.id);
    return row !== undefined;
  };
}
