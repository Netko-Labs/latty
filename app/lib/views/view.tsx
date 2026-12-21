/**
 * The Terminal's window, its layout only: one chrome row, the unified
 * title bar with the front tab's name, or the tabs themselves once there are
 * two (tab-strip.tsx), and a + for a new tab; then the front tab's grid
 * (terminal-body.tsx), in Ristretto's terminal colors (palette.ts) or the ones a
 * program set. Each tab is its own latty-engine (sessions.ts) with the shell
 * integration, so tabs are named by folder and command (naming.ts), new
 * tabs and windows open where the front tab is, ⌘↑ ⌘↓ jump between
 * prompts and failed commands are marked in the margin. The grid takes the
 * keyboard raw and sends every key to the engine, which encodes it the way
 * the program asked (libghostty-vt); ⇧PgUp and ⇧PgDn page through the
 * scrollback. The hooks hold the rest: the tabs and their shells
 * (sessions.ts), the size (use-grid-size.ts), the closing questions
 * (use-closing.ts), the menus (use-terminal-menus.ts), and the window's
 * standing effects (use-window-lifecycle.ts).
 */

import { hostname } from 'node:os';
import { AppWindow, ErrorState, SPACE, useDark } from '@dashios/ui';
import type { KeyDownInfo } from '@mirinjs/metal';
import { useEffect, useState } from 'react';
import type { Clipboard } from '../../platform/index.ts';
import { headline, stateLabel } from '../activity.ts';
import type { Engine } from '../engine.ts';
import { useClosing } from '../hooks/use-closing.ts';
import { useGridSize } from '../hooks/use-grid-size.ts';
import { useTabSessions } from '../hooks/use-tab-sessions.ts';
import { useTerminalMenus } from '../hooks/use-terminal-menus.ts';
import { useWindowLifecycle } from '../hooks/use-window-lifecycle.ts';
import { routeKey } from '../key-routing.ts';
import { localFolder, tabName } from '../naming.ts';
import { terminalPalette } from '../palette.ts';
import { useScreenPart } from '../store.ts';
import { activeTab, dismissAll, selectTab, type Tab } from '../tabs.ts';
import { ActivityPanel } from './activity.tsx';
import { FindBar } from './find.tsx';
import { LostNotice } from './grid-notes.tsx';
import { FONT_SIZE } from './line.tsx';
import { TerminalBody } from './terminal-body.tsx';
import { type Point, terminalOverlay } from './terminal-overlay.tsx';
import { titleCenter } from './title-center.tsx';
import { type Panel, Tools } from './tools.tsx';

export const TERMINAL_SIZE = { width: 760, height: 480 } as const;
/** The least window: the toolbar's row and a grid still worth typing in, about 40 columns by 10 rows. */
export const TERMINAL_LEAST = { width: 360, height: 200 } as const;

export interface TerminalWindowProps {
  /** latty-engine, or null when it isn't installed: the window says so. */
  binary: string | null;
  onExit(): void;
  /** Another window, its first shell in `folder` (home when null). */
  newWindow(folder: string | null): void;
  /** Retitle the window (the Dock, the switcher, the window list). */
  setTitle(title: string): void;
  /** Made once, by main.tsx: finding wl-copy is not a render's work. */
  clipboard: Clipboard;
  /** Where the first tab's shell starts (a window opened from another); home when null. */
  firstFolder?: string | null;
  /** What the first tab runs in place of the shell (`… -e htop`: an app whose desktop entry says `Terminal=true`). */
  firstCommand?: readonly string[] | null;
}

export function TerminalWindow(props: TerminalWindowProps) {
  if (props.binary === null) {
    return (
      <AppWindow title="Latty">
        <ErrorState
          testID="terminal-missing"
          title="Latty can’t start."
          message="Its engine, latty-engine, isn’t on this computer."
        />
      </AppWindow>
    );
  }
  return <Terminal {...props} binary={props.binary} />;
}

/** The two menus' places, and the grid's turn at the keyboard when one goes. */
function useMenusAt() {
  const [menuAt, setMenuAt] = useState<Point | null>(null);
  /** The tab strip's count was pressed: the menu of every tab, under it. */
  const [tabsMenuAt, setTabsMenuAt] = useState<Point | null>(null);
  /** Replace only the raw key target when a sheet releases the keyboard. */
  const [gridFocus, setGridFocus] = useState(0);
  const refocus = (): void => setGridFocus((n) => n + 1);
  const closeMenu = (): void => {
    setMenuAt(null);
    refocus();
  };
  const closeTabsMenu = (): void => {
    setTabsMenuAt(null);
    refocus();
  };
  return {
    menuAt,
    setMenuAt,
    tabsMenuAt,
    setTabsMenuAt,
    closeMenu,
    closeTabsMenu,
    gridFocus,
    refocus,
  };
}

/** The grid's keys: to the front tab's engine, or Return restarting a lost tab; ⇧PgUp and ⇧PgDn page by the grid's rows. */
function keyRouter(
  front: Tab | undefined,
  engine: () => Engine | undefined,
  restart: () => void,
  rows: () => number | undefined,
  chord: (key: KeyDownInfo) => boolean,
): (key: KeyDownInfo) => void {
  return (key) =>
    routeKey(key, {
      front,
      send: (input) => engine()?.send(input),
      restart,
      pageRows: Math.max(1, (rows() ?? 2) - 1),
      chord,
    });
}

function Terminal({
  binary,
  onExit,
  newWindow,
  setTitle: setWindowTitle,
  clipboard,
  firstFolder = null,
  firstCommand = null,
}: TerminalWindowProps & { binary: string }) {
  const dark = useDark();
  const palette = terminalPalette(dark);
  const home = process.env.HOME;
  const [fontSize, setFontSize] = useState(FONT_SIZE);
  const {
    menuAt,
    setMenuAt,
    tabsMenuAt,
    setTabsMenuAt,
    closeMenu,
    closeTabsMenu,
    gridFocus,
    refocus,
  } = useMenusAt();
  const { tabs, setTabs, sessions, bells } = useTabSessions({ binary, clipboard, palette });

  const [opened, setOpened] = useState<{ owner: number; panel: Panel } | null>(null);
  const panel = opened?.owner === tabs.active ? opened.panel : null;
  const setPanel = (next: Panel) => setOpened(next ? { owner: tabs.active, panel: next } : null);
  // A menu shortcut or the shell exiting can switch tabs behind an open panel.
  useEffect(() => {
    if (opened && opened.owner !== tabs.active) setOpened(null);
  }, [opened, tabs.active]);
  const closePanel = (): void => {
    setPanel(null);
    refocus();
  };
  const toggle = (next: Panel): void => {
    if (next === panel) closePanel();
    else setPanel(next);
  };
  const front = activeTab(tabs);
  const engine = () => (front ? sessions.engine(front.id) : undefined);
  /** Where a new tab or window opens: the front tab's folder, on this machine. */
  const here = (): string | null => localFolder(front?.naming.folder, hostname());
  const selected = useScreenPart(sessions.store, front?.id ?? -1, (screen) => screen.selected);
  const closing = useClosing({ sessions, onExit, refocus });
  const grid = useGridSize({ sessions, firstFolder, firstCommand, fontSize });
  const titles = tabs.list.map((tab) => tabName(tab.naming, home));
  const names = tabs.list.map((tab, index) => {
    const status = headline(tab.activity);
    const name = titles[index] ?? 'Latty';
    return status ? `${stateLabel(status)} · ${name}` : name;
  });
  const windowTitle = front ? tabName(front.naming, home) : 'Latty';
  useWindowLifecycle({ sessions, palette, tabs, onExit, title: windowTitle, setWindowTitle });
  const actions = useTerminalMenus({
    clipboard,
    selected,
    tabs,
    names,
    front,
    fontSize,
    setFontSize,
    setTabs,
    engine,
    here,
    sessions,
    newWindow,
    closing,
    find: () => setPanel('find'),
    activity: () => toggle('activity'),
  });

  /** Return in a lost tab, or the notice's Restart: its shell again, where it was, and the grid takes the keyboard. */
  const restart = (): void => {
    if (front) sessions.restart(front.id, here());
    refocus();
  };
  const route = keyRouter(front, engine, restart, () => sessions.size.current?.rows, actions.chord);
  const onKeyDown = (key: KeyDownInfo): void => {
    if (panel === 'activity') {
      if (key.key === 'escape') closePanel();
      else actions.chord(key);
      return;
    }
    route(key);
  };
  const openEngine = engine();
  const selectTabId = (id: number): void => setTabs((current) => selectTab(current, id));

  return (
    <AppWindow
      title={windowTitle}
      overlay={terminalOverlay({
        closing,
        menuAt,
        selected,
        actions,
        tabsMenuAt,
        tabs,
        names,
        onSelectTab: selectTabId,
        onCloseMenu: closeMenu,
        onCloseTabsMenu: closeTabsMenu,
      })}
      titleSlot={titleCenter({
        tabs,
        names,
        onSelect: selectTabId,
        onClose: closing.requestCloseTab,
        onMore: (at) => setTabsMenuAt({ x: at.x, y: at.y + at.height + SPACE.xs }),
      })}
      toolbar={
        <Tools tabs={tabs} panel={panel} toggle={toggle} newTab={() => sessions.open(here())} />
      }
      notice={front?.lost ? <LostNotice onRestart={restart} /> : undefined}
    >
      {panel === 'find' && openEngine && (
        <FindBar key={front?.id} engine={openEngine} close={closePanel} />
      )}
      <TerminalBody
        front={front}
        store={sessions.store}
        grid={grid}
        palette={palette}
        bells={bells}
        gridFocus={gridFocus}
        fontSize={fontSize}
        onKeyDown={onKeyDown}
        send={(input) => engine()?.send(input)}
        onContextMenu={(x, y) => setMenuAt({ x, y })}
      />
      {panel === 'activity' && (
        <ActivityPanel
          tabs={tabs}
          names={titles}
          visit={(id) => {
            selectTabId(id);
            closePanel();
          }}
          close={closePanel}
          dismiss={() => setTabs(dismissAll)}
        />
      )}
    </AppWindow>
  );
}
