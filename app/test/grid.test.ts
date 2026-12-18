import { expect, test } from 'bun:test';
import type { NativeEvent, NativeTransport } from '@mirinjs/metal';
import { MouseRoute } from '../lib/mouse.ts';
import {
  applyFrame,
  EMPTY_SCREEN,
  type Frame,
  parseEngineLine,
  singleCluster,
} from '../lib/screen.ts';
import { ScreenStore } from '../lib/store.ts';
import { gridSupport } from '../platform/index.ts';

const frame: Frame = {
  cols: 20,
  rows: 2,
  full: true,
  lines: [
    { y: 0, spans: [{ x: 0, w: 1, s: 'x' }] },
    { y: 1, spans: [{ x: 0, w: 2, s: '🇨🇴' }] },
  ],
  scroll: [2, 0, 2],
  selected: false,
  marks: [{ y: 0, failed: false }],
  cursor: { x: 0, y: 0, visible: true, style: 'block' },
};

test('identical full repaints wake no subscribers, cursor moves reuse rows, background updates stay local', () => {
  const store = new ScreenStore();
  const calls: number[] = [];
  const unsubscribe = store.subscribe(10, () => calls.push(10));
  store.update(10, (s) => applyFrame(s, frame));
  const before = store.get(10);
  store.update(10, (s) => applyFrame(s, structuredClone(frame)));
  expect(store.get(10)).toBe(before);
  store.update(11, (s) => applyFrame(s, frame));
  store.update(10, (s) =>
    applyFrame(s, { ...frame, lines: [], full: false, cursor: { ...frame.cursor, x: 3 } }),
  );
  const moved = store.get(10);
  expect(moved.cursor.x).toBe(3);
  expect(moved.lines).toBe(before.lines);
  expect(moved.marks).toBe(before.marks);
  expect(moved.scroll).toBe(before.scroll);
  const restyled = applyFrame(moved, {
    ...frame,
    lines: [{ y: 0, spans: [{ s: 'x', x: 0, w: 1, u: true, underline: 'double' }] }],
  });
  expect(restyled.lines[0]).not.toBe(before.lines[0]);
  expect(restyled.lines[1]).toBe(before.lines[1]);
  unsubscribe();
  store.delete(10);
  expect(store.get(10)).toBe(EMPTY_SCREEN);
  expect(calls).toEqual([10, 10]);
});

test('grid support is negotiated per window, including a silent and a late host', () => {
  const listeners: ((event: NativeEvent) => void)[] = [];
  const host: NativeTransport = {
    send() {},
    onClose() {},
    simulate() {},
    close() {},
    onEvent(listener) {
      listeners.push(listener);
    },
  };
  const first = gridSupport(host);
  const second = gridSupport(host);
  expect(first.getState().textGrid).toBe(false);
  listeners[0]?.({ type: 'protocol', nodeId: 'root', patches: 1, textGrid: true });
  expect(first.getState().textGrid).toBe(true);
  expect(second.getState().textGrid).toBe(false);
  listeners[0]?.({ type: 'active', nodeId: 'root', active: false });
  expect(first.getState()).toEqual({ active: false, textGrid: true });
  listeners[0]?.({ type: 'protocol', nodeId: 'root', patches: 1 });
  expect(first.getState().textGrid).toBe(false);
});

test('bad widths, coordinates and colors are rejected and underline decorations survive', () => {
  const read = (value: unknown) =>
    parseEngineLine(JSON.stringify({ t: 'frame', ...frame, ...(value as object) }));
  for (const cols of [-1, 0, 1.5, 65536]) expect(read({ cols })).toBeNull();
  const decoded = read({
    mouse: 'any',
    lines: [
      {
        y: 0,
        spans: [
          { x: 0, w: 0, s: 'x' },
          { x: 19, w: 2, s: '旗' },
          { s: 'a', x: 3, w: 1, b: 'yes', i: 1, fg: 'red', u: true, underline: 'curly' },
        ],
      },
    ],
  });
  if (decoded?.t !== 'frame') throw new Error('frame expected');
  expect(decoded.frame.lines[0]?.spans).toEqual([
    { s: 'a', x: 3, w: 1, u: true, underline: 'curly' },
  ]);
  expect(decoded.frame.mouse).toBe('any');
  expect(parseEngineLine('{"t":"found","request":2,"selected":2,"total":1}')).toBeNull();
  for (const text of ['🇨🇴', '👩‍💻', '❤️', 'é', '界']) expect(singleCluster(text)).toBe(true);
  for (const text of ['aa', 'xy', '界x', '']) expect(singleCluster(text)).toBe(false);
});

test('an entire Shift-drag stays local and wheel events use the last known grid position', () => {
  const route = new MouseRoute();
  const cell = { width: 7.5, height: 18 };
  const p = { x: 15, y: 12 };
  const down = { phase: 'down' as const, ...p };
  const moved = { phase: 'move' as const, ...p };
  expect(
    route.pointer(
      'button',
      { ...down, modifiers: { shift: true, control: false, alt: false, super: false } },
      p,
      cell,
    ),
  ).toBe('select');
  expect(route.pointer('button', moved, p, cell)).toBe('select');
  expect(route.pointer('button', down, p, cell)).toMatchObject({ phase: 'down', x: 16, y: 12 });
  expect(route.pointer(undefined, moved, p, cell)).toBeNull();
  const hover = { ...p, phase: 'hover' as const };
  expect(route.pointer('button', hover, p, cell)).toBeNull();
  expect(route.pointer('any', hover, p, cell)).toMatchObject({ phase: 'hover', x: 16 });
  expect(route.wheel(-1)).toMatchObject({ x: 16, y: 12, lines: -3 });
  expect(route.wheel(0.25).lines).toBe(0.25);
});
