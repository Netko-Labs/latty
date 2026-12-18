/**
 * The app's menus and their keys (keymap.ts): File, Edit, and View with the
 * face's size, the prompts before and after the view, and the tabs.
 */

import { enabledIds, type MenuItemSpec, type MenuSpec } from '../platform/index.ts';
import { type KeyAction, type Keymap, keymap } from './keymap.ts';

const SEPARATOR: MenuItemSpec = { type: 'separator' };

export interface TerminalMenuContext {
  /** Something is selected and the clipboard can be written (wl-copy is installed). */
  canCopy: boolean;
  /** The tabs' names in order, and which is in front. */
  tabs: readonly string[];
  active: number;
  /** The face can grow, or shrink, a step. */
  canGrow: boolean;
  canShrink: boolean;
  actions: {
    copy(): void;
    copyOutput(): void;
    find(): void;
    activity(): void;
    jumpUnread(): void;
    paste(): void;
    selectAll(): void;
    clear(): void;
    newWindow(): void;
    newTab(): void;
    closeTab(): void;
    closeWindow(): void;
    /** 1 a step bigger, -1 smaller, 0 back to the usual size. */
    zoom(step: -1 | 0 | 1): void;
    /** -1 the prompt before the view's top, 1 the one after. */
    jump(prompts: -1 | 1): void;
    /** -1 the tab before, 1 the one after. */
    stepTab(delta: number): void;
    /** The tab at `index` (a View row). */
    showIndex(index: number): void;
  };
}

/**
 * A tab's row: at most 36 characters, so the row and its key stay inside
 * a dropdown with no second cut. A longer name is cut in the
 * middle, its start and its end kept: two tabs of one long folder differ
 * at the end ("…-2026", "…-2027"), and a command at its start.
 */
export const TAB_LABEL = 36;

export function tabLabel(title: string): string {
  const chars = Array.from(title);
  if (chars.length <= TAB_LABEL) return title;
  const tail = Math.floor((TAB_LABEL - 1) / 3);
  const head = TAB_LABEL - 1 - tail;
  return `${chars.slice(0, head).join('').trimEnd()}…${chars
    .slice(chars.length - tail)
    .join('')
    .trimStart()}`;
}

export function terminalMenus(
  context: TerminalMenuContext,
  keys: Keymap = keymap(),
): { menus: MenuSpec[]; run: (id: string) => void } {
  const several = context.tabs.length > 1;
  const row = (id: KeyAction, label: string, enabled?: boolean): MenuItemSpec => ({
    id,
    label,
    chord: keys.actions[id],
    ...(enabled === undefined ? {} : { enabled }),
  });
  const tabRows: MenuItemSpec[] = context.tabs.map((title, index) => ({
    id: `tab-${index}`,
    label: tabLabel(title),
    chord: keys.tab(index, context.tabs.length),
    checked: index === context.active,
  }));
  const menus: MenuSpec[] = [
    {
      id: 'file',
      title: 'File',
      items: [
        row('new-window', 'New Window'),
        row('new-tab', 'New Tab'),
        SEPARATOR,
        row('close-tab', several ? 'Close Tab' : 'Close'),
        row('close-window', 'Close Window'),
      ],
    },
    {
      id: 'edit',
      title: 'Edit',
      items: [
        row('copy', 'Copy', context.canCopy),
        row('copy-output', 'Copy Last Output'),
        row('paste', 'Paste'),
        row('find', 'Find in Terminal…'),
        SEPARATOR,
        row('select-all', 'Select All'),
        row('clear', 'Clear Scrollback'),
      ],
    },
    {
      id: 'view',
      title: 'View',
      items: [
        row('bigger', 'Bigger', context.canGrow),
        row('smaller', 'Smaller', context.canShrink),
        row('actual-size', 'Actual Size'),
        SEPARATOR,
        row('activity', 'Show Activity'),
        row('jump-unread', 'Go to Latest Unread', several),
        SEPARATOR,
        row('previous-prompt', 'Previous Prompt'),
        row('next-prompt', 'Next Prompt'),
        SEPARATOR,
        row('previous-tab', 'Show Previous Tab', several),
        row('next-tab', 'Show Next Tab', several),
        SEPARATOR,
        ...tabRows,
      ],
    },
  ];
  const actions: Record<string, () => void> = {
    'new-window': context.actions.newWindow,
    'new-tab': context.actions.newTab,
    'close-tab': context.actions.closeTab,
    'close-window': context.actions.closeWindow,
    copy: context.actions.copy,
    'copy-output': context.actions.copyOutput,
    find: context.actions.find,
    activity: context.actions.activity,
    'jump-unread': context.actions.jumpUnread,
    paste: context.actions.paste,
    'select-all': context.actions.selectAll,
    clear: context.actions.clear,
    bigger: () => context.actions.zoom(1),
    smaller: () => context.actions.zoom(-1),
    'actual-size': () => context.actions.zoom(0),
    'previous-prompt': () => context.actions.jump(-1),
    'next-prompt': () => context.actions.jump(1),
    'previous-tab': () => context.actions.stepTab(-1),
    'next-tab': () => context.actions.stepTab(1),
  };
  const run = (id: string): void => {
    if (!enabledIds(menus).has(id)) return;
    const tab = /^tab-(\d+)$/.exec(id);
    if (tab) {
      context.actions.showIndex(Number(tab[1]));
      return;
    }
    actions[id]?.();
  };
  return { menus, run };
}
