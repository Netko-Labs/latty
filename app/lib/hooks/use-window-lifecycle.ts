/**
 * The Terminal window's standing effects, as its tabs come and go: every
 * tab's colors follow Dark Mode (a program's own stay its own), the window's
 * title follows the front tab, the last tab closing closes the window, and
 * unmounting stops every engine.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { useWindowActive } from '../../platform/index.ts';
import type { Engine } from '../engine.ts';
import type { TerminalPalette } from '../palette.ts';
import { colorsMessage, type Sessions } from '../sessions.ts';
import type { Tabs } from '../tabs.ts';

export interface WindowLifecycleInput {
  sessions: Sessions;
  palette: TerminalPalette;
  tabs: Tabs;
  onExit(): void;
  title: string;
  setWindowTitle(title: string): void;
}

export function useWindowLifecycle({
  sessions,
  palette,
  tabs,
  onExit,
  title,
  setWindowTitle,
}: WindowLifecycleInput): void {
  const foreground = sessions.engine(tabs.active);
  const active = useWindowActive();
  // Inactive windows can still be on screen. Only the other tabs are hidden.
  // Check newly created engines too, even when several opened in the same commit.
  const hidden = useRef(new WeakSet<Engine>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: sessions reads live engine refs. The foreground or number of tabs changes on launch.
  useLayoutEffect(() => {
    for (const engine of sessions.engines()) {
      const visible = engine === foreground;
      const wasVisible = !hidden.current.has(engine);
      if (visible === wasVisible) continue;
      if (visible) hidden.current.delete(engine);
      else hidden.current.add(engine);
      engine.send({ t: 'visibility', visible });
    }
  }, [foreground, tabs.list.length]);
  useEffect(() => {
    if (!active || !foreground) return;
    foreground.send({ t: 'focus', active: true });
    return () => foreground.send({ t: 'focus', active: false });
  }, [foreground, active]);
  // Dark Mode changes every tab's colors; programs' own stay theirs.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sessions is a facade over refs.
  useEffect(() => {
    sessions.broadcast(colorsMessage(palette));
  }, [palette]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: on unmount only.
  useEffect(
    () => () => {
      for (const each of sessions.engines()) each.stop();
    },
    [],
  );
  // The last tab closing (its shell exited, or ⌘W) closes the window.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sessions is a facade over refs.
  useEffect(() => {
    if (sessions.started() && tabs.list.length === 0) onExit();
  }, [tabs, onExit]);
  useEffect(() => {
    setWindowTitle(title);
  }, [title, setWindowTitle]);
}
