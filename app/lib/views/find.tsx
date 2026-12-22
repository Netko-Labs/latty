/** Results stay with the engine which owns the scrollback. A delayed reply
 * from a previous search may never replace the current count. */
import { SearchField, SPACE, ToolbarButton, useColors } from '@dashios/ui';
import { View } from '@mirinjs/metal';
import { useEffect, useRef, useState } from 'react';
import type { Engine } from '../engine.ts';
import { CLOSE, DOWN, UP } from './tools.tsx';

export function FindBar({ engine, close }: { engine: Pick<Engine, 'find'>; close(): void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const serial = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      serial.current++;
      void engine.find('');
    },
    [engine],
  );

  const search = (needle: string, previous = false, delay = 0): void => {
    if (timer.current) clearTimeout(timer.current);
    const id = ++serial.current;
    if (Buffer.byteLength(needle) > 1024) {
      setStatus('Too long');
      void engine.find('');
      return;
    }
    if (needle === '') {
      setStatus(null);
      void engine.find('');
      return;
    }
    setStatus('Searching…');
    timer.current = setTimeout(() => {
      void engine.find(needle, previous).then((result) => {
        if (serial.current !== id) return;
        setStatus(
          !result
            ? 'Unavailable'
            : result.total === 0
              ? 'Not found'
              : `${result.selected} of ${result.total}`,
        );
      });
    }, delay);
  };

  return (
    <View
      testID="terminal-find-bar"
      style={{
        backgroundColor: colors.menu,
        flexDirection: 'row',
        alignItems: 'center',
        padding: SPACE.s,
        gap: SPACE.xs,
        flexShrink: 0,
      }}
    >
      <SearchField
        testID="terminal-find-query"
        width="fill"
        minWidth={80}
        value={text}
        placeholder="Find in terminal"
        variant="find"
        autoFocus
        status={status}
        onChangeText={(value) => {
          setText(value);
          search(value, false, 90);
        }}
        onSubmit={(needle) => search(needle)}
        onKeyPress={(key) => {
          if (key === 'Escape') close();
          else search(text, key === 'ArrowDown');
        }}
      />
      <ToolbarButton
        testID="terminal-find-older"
        tooltip="Older match"
        glyph={UP}
        disabled={!text}
        onPress={() => search(text)}
      />
      <ToolbarButton
        testID="terminal-find-newer"
        tooltip="Newer match"
        glyph={DOWN}
        disabled={!text}
        onPress={() => search(text, true)}
      />
      <ToolbarButton
        testID="terminal-find-close"
        tooltip="Close find"
        glyph={CLOSE}
        onPress={close}
      />
    </View>
  );
}
