import type { KeyDownInfo } from '@mirinjs/metal';
import { flavor } from './flavor.ts';
import type { Chord, Flavor } from './types.ts';

const KEY_GLYPHS: Readonly<Record<string, string>> = {
  up: '↑',
  down: '↓',
  pageup: 'PgUp',
  pagedown: 'PgDn',
};

function keyLabel(chord: Chord): string {
  const key = chord.keys[0] ?? '';
  return KEY_GLYPHS[key] ?? key.toUpperCase();
}

/** "⇧⌘W" on macOS, "⇧❖W" on Dashi (its shell reads the row's keys from this), "Ctrl+Shift+W" on Linux. */
export function chordLabel(chord: Chord, where: Flavor = flavor()): string {
  if (where === 'linux') {
    const names = [
      chord.ctrl && 'Ctrl',
      chord.alt && 'Alt',
      chord.shift && 'Shift',
      chord.meta && 'Super',
    ];
    return [...names.filter(Boolean), keyLabel(chord)].join('+');
  }
  const command = where === 'macos' ? '⌘' : '❖';
  const glyphs = [chord.ctrl && '⌃', chord.alt && '⌥', chord.shift && '⇧', chord.meta && command];
  return `${glyphs.filter(Boolean).join('')}${keyLabel(chord)}`;
}

export function chordMatches(key: KeyDownInfo, chord: Chord): boolean {
  return (
    chord.keys.includes(key.key.toLowerCase()) &&
    key.ctrl === (chord.ctrl ?? false) &&
    key.alt === (chord.alt ?? false) &&
    key.shift === (chord.shift ?? false) &&
    key.meta === (chord.meta ?? false)
  );
}

/** The chord as a native menu takes it (Cmd or Cmd+Shift with one letter or digit), else undefined. */
export function nativeShortcut(chord: Chord): string | undefined {
  const key = chord.keys[0] ?? '';
  if (!chord.meta || chord.ctrl || chord.alt || !/^[a-z0-9]$/.test(key)) return undefined;
  return `Cmd+${chord.shift ? 'Shift+' : ''}${key.toUpperCase()}`;
}
