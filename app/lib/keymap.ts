import { type Chord, type Flavor, flavor } from '../platform/index.ts';

export type KeyAction =
  | 'new-window'
  | 'new-tab'
  | 'close-tab'
  | 'close-window'
  | 'copy-output'
  | 'find'
  | 'activity'
  | 'jump-unread'
  | 'copy'
  | 'paste'
  | 'select-all'
  | 'clear'
  | 'bigger'
  | 'smaller'
  | 'actual-size'
  | 'previous-prompt'
  | 'next-prompt'
  | 'previous-tab'
  | 'next-tab';

export interface Keymap {
  actions: Readonly<Record<KeyAction, Chord>>;
  /** The key of the tab at `index`; the ninth key is the last tab's. */
  tab(index: number, count: number): Chord | undefined;
}

const command = (key: string, shift = false): Chord => ({ keys: [key], meta: true, shift });
const controlShift = (key: string): Chord => ({ keys: [key], ctrl: true, shift: true });

/** macOS's own, and Dashi's on ❖: Ctrl stays the program's. */
const COMMAND: Keymap = {
  actions: {
    'new-window': command('n'),
    'new-tab': command('t'),
    'close-tab': command('w'),
    'close-window': command('w', true),
    copy: command('c'),
    'copy-output': command('c', true),
    find: command('f'),
    activity: command('i', true),
    'jump-unread': command('u', true),
    paste: command('v'),
    'select-all': command('a'),
    clear: command('k'),
    bigger: { keys: ['=', '+'], meta: true },
    smaller: command('-'),
    'actual-size': command('0'),
    'previous-prompt': command('up'),
    'next-prompt': command('down'),
    'previous-tab': { keys: ['[', '{'], meta: true, shift: true },
    'next-tab': { keys: [']', '}'], meta: true, shift: true },
  },
  tab: (index, count) => {
    if (index < 8) return command(String(index + 1));
    return index === count - 1 ? command('9') : undefined;
  },
};

/** Linux terminals' habit: Ctrl+Shift, since Ctrl alone is the program's. */
const CONTROL_SHIFT: Keymap = {
  actions: {
    'new-window': controlShift('n'),
    'new-tab': controlShift('t'),
    'close-tab': controlShift('w'),
    'close-window': controlShift('q'),
    copy: controlShift('c'),
    'copy-output': controlShift('o'),
    find: controlShift('f'),
    activity: controlShift('i'),
    'jump-unread': controlShift('u'),
    paste: controlShift('v'),
    'select-all': controlShift('a'),
    clear: controlShift('k'),
    bigger: { keys: ['=', '+'], ctrl: true },
    smaller: { keys: ['-'], ctrl: true },
    'actual-size': { keys: ['0'], ctrl: true },
    'previous-prompt': controlShift('up'),
    'next-prompt': controlShift('down'),
    'previous-tab': { keys: ['pageup'], ctrl: true },
    'next-tab': { keys: ['pagedown'], ctrl: true },
  },
  tab: (index, count) => {
    if (index < 8) return { keys: [String(index + 1)], alt: true };
    return index === count - 1 ? { keys: ['9'], alt: true } : undefined;
  },
};

export function keymapFor(where: Flavor): Keymap {
  return where === 'linux' ? CONTROL_SHIFT : COMMAND;
}

export function keymap(): Keymap {
  return keymapFor(flavor());
}
