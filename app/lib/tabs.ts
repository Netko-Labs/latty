/**
 * A Terminal window's tabs: one latty-engine each, in the order the title
 * bar shows them, one of them in front. Pure: the view keeps a `Tabs` in
 * state, the engines beside it keyed by the tab's id, and each tab's screen
 * in the store (store.ts), so a frame doesn't re-render the tabs.
 */

import { type Activity, dismissed, needsAttention, QUIET } from './activity.ts';
import { type Naming, UNNAMED } from './naming.ts';

export interface Tab {
  id: number;
  /** What it is called (naming.ts). */
  naming: Naming;
  /** The bell rang while the tab was behind another: a dot on it until it comes forward. */
  rang: boolean;
  activity: Activity;
  /** Monotone while there are unread tabs. Zero once the owner has visited. */
  unread: number;
  startedAt: number | null;
  /** Its engine went away without the shell exiting: the grid says so and Return starts another. */
  lost: boolean;
}

export interface Tabs {
  list: readonly Tab[];
  /** The id of the tab in front; -1 once the last has closed. */
  active: number;
}

export const NO_TABS: Tabs = { list: [], active: -1 };

export function newTab(id: number): Tab {
  return {
    id,
    naming: UNNAMED,
    rang: false,
    activity: QUIET,
    unread: 0,
    startedAt: null,
    lost: false,
  };
}

/** `tab` opened just after the one in front, and brought to the front. */
export function addTab(tabs: Tabs, tab: Tab): Tabs {
  const at = tabs.list.findIndex((each) => each.id === tabs.active);
  const list = [...tabs.list];
  list.splice(at < 0 ? list.length : at + 1, 0, tab);
  return { list, active: tab.id };
}

/** Without tab `id`; closing the one in front brings its right neighbor forward (its left one at the end). Empty once the last closes. */
export function closeTab(tabs: Tabs, id: number): Tabs {
  const at = tabs.list.findIndex((tab) => tab.id === id);
  if (at < 0) return tabs;
  const list = tabs.list.filter((tab) => tab.id !== id);
  if (list.length === 0) return NO_TABS;
  if (tabs.active !== id) return { list, active: tabs.active };
  return front({ list, active: (list[at] ?? list[at - 1] ?? list[0])?.id ?? -1 });
}

/** The tab in front has been seen: its bell dot goes. */
function front(tabs: Tabs): Tabs {
  const tab = activeTab(tabs);
  return tab?.unread || tab?.rang
    ? updateTab(tabs, tab.id, (each) => ({ ...each, rang: false, unread: 0 }))
    : tabs;
}

export function selectTab(tabs: Tabs, id: number): Tabs {
  if (tabs.active === id) return front(tabs);
  return tabs.list.some((tab) => tab.id === id) ? front({ ...tabs, active: id }) : tabs;
}

/** The tab `delta` places from the one in front, wrapping around (⇧⌘[ and ⇧⌘]). */
export function stepTab(tabs: Tabs, delta: number): Tabs {
  const count = tabs.list.length;
  if (count === 0) return tabs;
  const at = Math.max(
    0,
    tabs.list.findIndex((tab) => tab.id === tabs.active),
  );
  const next = tabs.list[(((at + delta) % count) + count) % count];
  return next ? selectTab(tabs, next.id) : tabs;
}

/** The tab at `index` in front (the View menu's rows, ⌘1…⌘9). */
export function showIndex(tabs: Tabs, index: number): Tabs {
  const tab = tabs.list[index];
  return tab ? selectTab(tabs, tab.id) : tabs;
}

/** Tab `id` changed by `change`; the same object when nothing changed, so the window doesn't re-render. */
export function updateTab(tabs: Tabs, id: number, change: (tab: Tab) => Tab): Tabs {
  let changed = false;
  const list = tabs.list.map((tab) => {
    if (tab.id !== id) return tab;
    const next = change(tab);
    changed = next !== tab;
    return next;
  });
  return changed ? { ...tabs, list } : tabs;
}

/** The bell rang in tab `id`: a dot when it is behind another (the one in front flashes instead). */
export function ring(tabs: Tabs, id: number): Tabs {
  if (id === tabs.active) return tabs;
  const unread = nextUnread(tabs);
  return updateTab(tabs, id, (tab) =>
    tab.rang && tab.unread === unread - 1 ? tab : { ...tab, rang: true, unread },
  );
}

export function activeTab(tabs: Tabs): Tab | undefined {
  return tabs.list.find((tab) => tab.id === tabs.active);
}

function nextUnread(tabs: Tabs): number {
  return tabs.list.reduce((last, tab) => Math.max(last, tab.unread), 0) + 1;
}

/** A new request behind the current tab raises it in the unread queue.
 * Ordinary progress cannot steal that position or leave a stale dot. */
export function withActivity(tabs: Tabs, tab: Tab, activity: Activity): Tab {
  if (activity === tab.activity) return tab;
  let unread = tab.unread;
  if (tab.id !== tabs.active) {
    let pending = tab.rang;
    for (const item of activity.values()) {
      if (!needsAttention(item)) continue;
      pending = true;
      if (tab.activity.get(item.id) !== item) {
        unread = nextUnread(tabs);
        break;
      }
    }
    if (!pending) unread = 0;
  }
  return { ...tab, activity, unread };
}

export function jumpUnread(tabs: Tabs): Tabs {
  const newest = tabs.list.reduce<Tab | undefined>(
    (last, tab) => (tab.unread > (last?.unread ?? 0) ? tab : last),
    undefined,
  );
  return newest ? selectTab(tabs, newest.id) : tabs;
}

/** Mark everything read in one pass, leaving live jobs in place. */
export function dismissAll(tabs: Tabs): Tabs {
  let changed = false;
  const list = tabs.list.map((tab) => {
    const activity = dismissed(tab.activity);
    if (tab.activity === activity && !tab.unread && !tab.rang) return tab;
    changed = true;
    return { ...tab, activity, rang: false, unread: 0 };
  });
  return changed ? { ...tabs, list } : tabs;
}
