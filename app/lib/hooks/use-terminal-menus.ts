/** The menus (menus.ts) and the actions they share with the context menu, shown and keyed by the platform. */

import type { KeyDownInfo } from '@mirinjs/metal';
import { type Clipboard, useAppMenus } from '../../platform/index.ts';
import type { Engine } from '../engine.ts';
import { terminalMenus } from '../menus.ts';
import type { Sessions } from '../sessions.ts';
import { jumpUnread, showIndex, stepTab, type Tab, type Tabs } from '../tabs.ts';
import { FONT_SIZE, stepFontSize } from '../views/line.tsx';
import type { Closing } from './use-closing.ts';

export interface TerminalMenuActions {
  copy(): void;
  copyOutput(): void;
  find(): void;
  paste(): void;
  selectAll(): void;
  clear(): void;
  /** A key in the grid: true when it was one of the menus' and never the program's. */
  chord(key: KeyDownInfo): boolean;
}

export interface TerminalMenuInput {
  clipboard: Clipboard;
  /** The grid has a selection: Copy is on. */
  selected: boolean;
  find(): void;
  activity(): void;
  tabs: Tabs;
  names: readonly string[];
  front: Tab | undefined;
  fontSize: number;
  setFontSize(update: (size: number) => number): void;
  setTabs(change: (tabs: Tabs) => Tabs): void;
  engine(): Pick<Engine, 'send'> | undefined;
  /** The folder a new tab or window opens in: the front tab's, on this machine. */
  here(): string | null;
  sessions: Pick<Sessions, 'open'>;
  newWindow(folder: string | null): void;
  closing: Pick<Closing, 'requestCloseTab' | 'requestCloseWindow'>;
}

export function useTerminalMenus({
  clipboard,
  selected,
  find,
  activity,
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
}: TerminalMenuInput): TerminalMenuActions {
  const actions: Omit<TerminalMenuActions, 'chord'> = {
    copy: () => engine()?.send({ t: 'copy' }),
    copyOutput: () => engine()?.send({ t: 'copy-output' }),
    find,
    paste: () => {
      void clipboard.readText().then((text) => {
        if (text) engine()?.send({ t: 'paste', text });
      });
    },
    selectAll: () => engine()?.send({ t: 'select-all' }),
    clear: () => engine()?.send({ t: 'clear' }),
  };
  const { menus, run } = terminalMenus({
    canCopy: clipboard.canWrite && selected,
    tabs: names,
    active: tabs.list.findIndex((tab) => tab.id === tabs.active),
    canGrow: stepFontSize(fontSize, 1) !== fontSize,
    canShrink: stepFontSize(fontSize, -1) !== fontSize,
    actions: {
      ...actions,
      activity,
      jumpUnread: () => setTabs(jumpUnread),
      newWindow: () => newWindow(here()),
      newTab: () => sessions.open(here()),
      closeTab: () => front && closing.requestCloseTab(front.id),
      closeWindow: closing.requestCloseWindow,
      zoom: (step) => setFontSize((size) => (step === 0 ? FONT_SIZE : stepFontSize(size, step))),
      jump: (prompts) => engine()?.send({ t: 'jump', prompts }),
      stepTab: (delta) => setTabs((current) => stepTab(current, delta)),
      showIndex: (index) => setTabs((current) => showIndex(current, index)),
    },
  });
  return { ...actions, chord: useAppMenus(menus, run) };
}
