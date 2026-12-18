import { expect, test } from 'bun:test';
import type { KeyDownInfo } from '@mirinjs/metal';
import { nativeShortcut } from '../platform/chords.ts';
import { chordMatches, chordRow, flavorOf, type MenuSpec, nativeMenus } from '../platform/index.ts';

const key = (name: string, held: Partial<KeyDownInfo> = {}): KeyDownInfo => ({
  key: name,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  repeat: false,
  ...held,
});

const MENUS: MenuSpec[] = [
  {
    id: 'edit',
    title: 'Edit',
    items: [
      {
        id: 'copy',
        label: 'Copy',
        chord: { keys: ['c'], ctrl: true, shift: true },
        enabled: false,
      },
      { type: 'separator' },
      { id: 'bigger', label: 'Bigger', chord: { keys: ['=', '+'], meta: true } },
      { id: 'tab-0', label: 'zsh', chord: { keys: ['1'], meta: true }, checked: true },
    ],
  },
];

test('Dashi is where its menus socket is; a Mac is a Mac; any other Linux is Linux', () => {
  const socket = (path: string): boolean => path === '/run/user/1000/dashi-menus.sock';
  expect(flavorOf('darwin', { XDG_RUNTIME_DIR: '/run/user/1000' }, socket)).toBe('macos');
  expect(flavorOf('linux', { XDG_RUNTIME_DIR: '/run/user/1000' }, socket)).toBe('dashi');
  expect(flavorOf('linux', { XDG_RUNTIME_DIR: '/run/user/1001' }, socket)).toBe('linux');
  expect(flavorOf('linux', {}, socket)).toBe('linux');
});

test('a chord needs its own modifiers and no others', () => {
  const copy = { keys: ['c'], ctrl: true, shift: true };
  expect(chordMatches(key('C', { ctrl: true, shift: true }), copy)).toBe(true);
  expect(chordMatches(key('c', { ctrl: true }), copy)).toBe(false);
  expect(chordMatches(key('c', { ctrl: true, shift: true, alt: true }), copy)).toBe(false);
  expect(chordMatches(key('+', { meta: true }), { keys: ['=', '+'], meta: true })).toBe(true);
});

test("a row that can't be chosen still takes its key: Ctrl+Shift+C never reaches the program as Ctrl+C", () => {
  expect(chordRow(MENUS, key('c', { ctrl: true, shift: true }))).toEqual({
    id: 'copy',
    enabled: false,
  });
  expect(chordRow(MENUS, key('=', { meta: true }))).toEqual({ id: 'bigger', enabled: true });
  expect(chordRow(MENUS, key('c', { ctrl: true }))).toBeUndefined();
});

test('a native menu shows the keys it can take, under the app menu and its Quit', () => {
  expect(nativeShortcut({ keys: ['w'], meta: true, shift: true })).toBe('Cmd+Shift+W');
  expect(nativeShortcut({ keys: ['up'], meta: true })).toBeUndefined();
  expect(nativeShortcut({ keys: ['c'], ctrl: true, shift: true })).toBeUndefined();
  const [app, edit] = nativeMenus('Latty', MENUS);
  expect(app).toEqual({
    label: 'Latty',
    items: [{ type: 'command', id: 'quit', label: 'Quit Latty', shortcut: 'Cmd+Q' }],
  });
  expect(edit?.items).toEqual([
    {
      type: 'command',
      id: 'copy',
      label: 'Copy',
      shortcut: undefined,
      checked: undefined,
      disabled: true,
    },
    { type: 'separator' },
    {
      type: 'command',
      id: 'bigger',
      label: 'Bigger',
      shortcut: undefined,
      checked: undefined,
      disabled: false,
    },
    {
      type: 'command',
      id: 'tab-0',
      label: 'zsh',
      shortcut: 'Cmd+1',
      checked: true,
      disabled: false,
    },
  ]);
});
