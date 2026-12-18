import type { NativeHostTransport } from '@mirinjs/metal';

/** Where Latty runs: decides its keys, its menus and who draws them. */
export type Flavor = 'dashi' | 'macos' | 'linux';

export interface Clipboard {
  canWrite: boolean;
  writeText(text: string): Promise<boolean>;
  readText(): Promise<string | null>;
}

/** A key with every modifier it needs, as the Metal host names them; `keys` are alternatives. */
export interface Chord {
  keys: readonly string[];
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
}

export type MenuItemSpec =
  | {
      type?: 'item';
      id: string;
      label: string;
      chord?: Chord;
      enabled?: boolean;
      checked?: boolean;
    }
  | { type: 'separator' };

export interface MenuSpec {
  id: string;
  title: string;
  items: readonly MenuItemSpec[];
}

export type CloseReason = 'close' | 'quit';
export type CloseAnswer = (reason: CloseReason) => void;

export interface Size {
  width: number;
  height: number;
}

export interface AppOptions {
  id: string;
  title: string;
  size: Size;
  minSize: Size;
  host: string;
}

export interface AppWindow {
  host: NativeHostTransport;
  clipboard: Clipboard;
  quit(code?: number): void;
  setTitle(title: string): void;
}
