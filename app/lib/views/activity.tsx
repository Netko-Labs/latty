/** Program output can label its own row, never an action. Latty supplies
 * each tab number, state, and destination, even if titles are identical. */
import { Button, SPACE, ToolbarButton, TYPE, useColors, WEIGHT } from '@dashios/ui';
import { ScrollView, Text, View } from '@mirinjs/metal';
import { type Entry, finished, program, stateLabel } from '../activity.ts';
import type { Tab, Tabs } from '../tabs.ts';
import { CLOSE } from './tools.tsx';

interface ActivityProps {
  tabs: Tabs;
  names: readonly string[];
  visit(id: number): void;
  dismiss(): void;
  close(): void;
}

function EntryRow({ tab, item }: { tab: Tab; item: Entry }) {
  const colors = useColors();
  const scope = program(tab.activity, item);
  const label = item.title || (!item.id.startsWith('@') ? item.id : '');
  const identity = [scope, label].filter(Boolean).join(' / ');
  return (
    <View style={{ gap: 2, paddingVertical: SPACE.xs }}>
      <Text
        numberOfLines={1}
        style={{
          fontSize: TYPE.secondary.size,
          color: item.state === 'error' ? colors.error : colors.text,
        }}
      >
        {[stateLabel(item), identity].filter(Boolean).join('  ·  ')}
      </Text>
      {item.message !== '' && (
        <Text numberOfLines={1} style={{ fontSize: TYPE.secondary.size, color: colors.textMuted }}>
          {item.message}
        </Text>
      )}
    </View>
  );
}

export function ActivityPanel({ tabs, names, visit, dismiss, close }: ActivityProps) {
  const colors = useColors();
  const groups = tabs.list
    .map((tab, index) => ({ tab, index }))
    .filter(({ tab }) => tab.activity.size > 0 || tab.rang || tab.startedAt !== null)
    .sort((a, b) => b.tab.unread - a.tab.unread);
  const canDismiss = groups.some(
    ({ tab }) => tab.unread > 0 || tab.rang || Array.from(tab.activity.values()).some(finished),
  );
  return (
    <View
      testID="terminal-activity-panel"
      style={{
        position: 'absolute',
        top: SPACE.xs,
        right: SPACE.s,
        bottom: SPACE.s,
        width: 332,
        borderRadius: 12,
        borderColor: colors.separator,
        borderWidth: 1,
        backgroundColor: colors.menu,
        padding: SPACE.gap,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: WEIGHT.semibold }}>Activity</Text>
        </View>
        <Button
          testID="terminal-activity-dismiss"
          label="Mark read"
          size="small"
          disabled={!canDismiss}
          onPress={dismiss}
        />
        <ToolbarButton
          testID="terminal-activity-close"
          glyph={CLOSE}
          tooltip="Close activity"
          onPress={close}
        />
      </View>
      {groups.length === 0 ? (
        <Text style={{ color: colors.textMuted, fontSize: TYPE.secondary.size }}>
          Progress, requests and completed commands appear here.
        </Text>
      ) : (
        <ScrollView testID="terminal-activity-rows" style={{ flex: 1 }}>
          {groups.map(({ tab, index }) => {
            const name = `Tab ${index + 1}  ·  ${names[index] ?? 'Latty'}`;
            const entries = Array.from(tab.activity.values()).reverse();
            // A shell command can run without ever emitting progress or program status.
            const showCommand = tab.startedAt !== null && entries.every(finished);
            return (
              <View
                key={tab.id}
                testID={`terminal-activity-tab-${tab.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Go to ${name}`}
                focusable
                onPress={() => visit(tab.id)}
                style={{
                  padding: SPACE.s,
                  borderRadius: 8,
                  hoverBackgroundColor: colors.hover,
                  flexShrink: 0,
                }}
              >
                <Text numberOfLines={1} style={{ color: colors.text, fontWeight: WEIGHT.semibold }}>
                  {`${tab.unread ? '●  ' : ''}${name}`}
                </Text>
                {showCommand && <Text style={{ color: colors.textMuted }}>Command running</Text>}
                {tab.rang && <Text style={{ color: colors.textMuted }}>Bell</Text>}
                {entries.map((item) => (
                  <EntryRow key={item.id} item={item} tab={tab} />
                ))}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}
