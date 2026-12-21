/**
 * The Terminal's overlay, one at a time: the question when a close would end
 * a running program (ConfirmSheet), else the grid's context menu, else the
 * tabs' menu under the strip's count. A question is answered before any menu.
 */

import { ConfirmSheet, MENU_SEPARATOR, PopupMenu } from '@dashios/ui';
import type { ReactNode } from 'react';
import { chordLabel } from '../../platform/index.ts';
import { closeCopy } from '../closing.ts';
import type { Closing } from '../hooks/use-closing.ts';
import type { TerminalMenuActions } from '../hooks/use-terminal-menus.ts';
import { keymap } from '../keymap.ts';
import { tabLabel } from '../menus.ts';
import type { Tabs } from '../tabs.ts';

export interface Point {
  x: number;
  y: number;
}

export interface TerminalOverlayInput {
  closing: Closing;
  /** The grid's context menu, at a point, while it is open. */
  menuAt: Point | null;
  /** The selection is there: Copy is on. */
  selected: boolean;
  actions: TerminalMenuActions;
  /** The tab strip's count's menu, at a point, while it is open: every tab, as the View menu lists them. */
  tabsMenuAt: Point | null;
  tabs: Tabs;
  names: readonly string[];
  onSelectTab(id: number): void;
  onCloseMenu(): void;
  onCloseTabsMenu(): void;
}

export function terminalOverlay({
  closing,
  menuAt,
  selected,
  actions,
  tabsMenuAt,
  tabs,
  names,
  onSelectTab,
  onCloseMenu,
  onCloseTabsMenu,
}: TerminalOverlayInput): ReactNode {
  const { asking } = closing;
  const keys = keymap();
  const key = (
    action: 'copy' | 'copy-output' | 'find' | 'paste' | 'select-all' | 'clear',
  ): string => chordLabel(keys.actions[action]);
  const question = asking && closeCopy(asking);
  if (asking && question) {
    return (
      <ConfirmSheet
        testID="close-running"
        title={question.title}
        message={question.message}
        confirmLabel={question.confirmLabel}
        danger
        onCancel={closing.cancel}
        onConfirm={closing.confirm}
      />
    );
  }
  if (menuAt) {
    return (
      <PopupMenu
        testID="terminal-menu"
        x={menuAt.x}
        y={menuAt.y}
        onClose={onCloseMenu}
        items={[
          { label: 'Copy', keys: key('copy'), disabled: !selected, onPress: actions.copy },
          { label: 'Copy Last Output', keys: key('copy-output'), onPress: actions.copyOutput },
          { label: 'Find in Terminal…', keys: key('find'), onPress: actions.find },
          { label: 'Paste', keys: key('paste'), onPress: actions.paste },
          { label: 'Select All', keys: key('select-all'), onPress: actions.selectAll },
          MENU_SEPARATOR,
          { label: 'Clear Scrollback', keys: key('clear'), onPress: actions.clear },
        ]}
      />
    );
  }
  if (tabsMenuAt) {
    return (
      <PopupMenu
        testID="terminal-tabs-menu"
        x={tabsMenuAt.x}
        y={tabsMenuAt.y}
        // Under the count, slid back inside the window rather than flipped over the tabs.
        flip={false}
        onClose={onCloseTabsMenu}
        // The View menu's tab rows, here too: the same names, the same keys.
        items={tabs.list.map((tab, index) => {
          const chord = keys.tab(index, tabs.list.length);
          return {
            label: tabLabel(names[index] ?? 'Latty'),
            checked: tab.id === tabs.active,
            ...(chord ? { keys: chordLabel(chord) } : {}),
            onPress: () => onSelectTab(tab.id),
          };
        })}
      />
    );
  }
  return undefined;
}
