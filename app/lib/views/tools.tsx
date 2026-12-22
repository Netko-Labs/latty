/** Terminal-specific controls in the window bar. */
import { ToolbarButton } from '@dashios/ui';
import { headline, stateLabel } from '../activity.ts';
import { activeTab, type Tabs } from '../tabs.ts';

export type Panel = 'find' | 'activity' | null;

const icon = (path: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="${path}" stroke="#000" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PLUS = icon('M8 3.5v9M3.5 8h9');
const FIND = icon('M11 6.8a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0ZM10 10l4 4');
const ACTIVITY = icon('M1 8h3l2-5 4 10 2-5h3');
export const UP = icon('M3 10l5-5 5 5');
export const DOWN = icon('M3 6l5 5 5-5');
export const CLOSE = icon('M4 4l8 8M4 12l8-8');

interface Props {
  tabs: Tabs;
  panel: Panel;
  toggle(panel: Panel): void;
  newTab(): void;
}

export function Tools({ tabs, panel, toggle, newTab }: Props) {
  const count = tabs.list.filter((tab) => tab.unread > 0).length;
  const current = activeTab(tabs);
  const status = current && headline(current.activity);
  const summary = count ? `${count} unread` : status ? stateLabel(status) : undefined;
  return (
    <>
      <ToolbarButton
        testID="terminal-find"
        glyph={FIND}
        tooltip="Find in terminal"
        disabled={!current || current.lost}
        active={panel === 'find'}
        onPress={() => toggle('find')}
      />
      <ToolbarButton
        testID="terminal-activity"
        glyph={ACTIVITY}
        tooltip="Show activity"
        label={summary}
        active={panel === 'activity'}
        onPress={() => toggle('activity')}
      />
      <ToolbarButton testID="terminal-tab-new" glyph={PLUS} tooltip="New tab" onPress={newTab} />
    </>
  );
}
