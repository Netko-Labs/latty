import { expect, test } from 'bun:test';
import { type NativeTransport, render, View } from '@mirinjs/metal';
import { DARK_TERMINAL } from '../lib/palette.ts';
import { applyFrame, type Frame } from '../lib/screen.ts';
import { ScreenStore } from '../lib/store.ts';
import { lookFor } from '../lib/views/line.tsx';
import { Rows } from '../lib/views/rows.tsx';
import { NativeGrid } from '../platform/index.ts';
import { flush } from './support/time.ts';

function frame(tick: number, rows = 19, changed?: number[]): Frame {
  const numbers = changed ?? Array.from({ length: rows }, (_, i) => i);
  return {
    rows,
    cols: 8,
    selected: false,
    scroll: [0, rows, rows],
    marks: [],
    cursor: { x: tick % 8, y: 0, visible: true, style: 'block' },
    full: !changed,
    lines: numbers.map((y) => ({
      y,
      spans: [
        { x: 0, w: 1, s: String(tick), b: true },
        { x: 1, w: 2, s: '界', sel: y === 10 },
      ],
    })),
  };
}

function update(store: ScreenStore, next: Frame) {
  store.update(1, (before) => applyFrame(before, next));
}

test('only consecutive dense updates join a band, preserving unchanged bands and the short tail', () => {
  const store = new ScreenStore();
  const bands = () => store.tab(1).getState().bands;
  const grouped = () => bands().map((band) => band.grouped);
  update(store, frame(0));
  expect(bands().map((band) => band.lines.length)).toEqual([8, 8, 3]);
  update(store, frame(1));
  expect(grouped()).toEqual([false, false, false]);
  // The engine can send a full frame when just six of eight rows changed.
  const next = frame(2);
  next.lines.splice(6, 2, ...frame(1).lines.slice(6, 8));
  update(store, next);
  expect(grouped()).toEqual([true, true, true]);
  const before = bands();
  update(store, structuredClone(next));
  update(store, frame(3, 19, []));
  expect(bands()).toBe(before);
  update(store, frame(4, 19, [10]));
  expect(grouped()).toEqual([true, false, true]);
  expect(bands()[0]).toBe(before[0]);
  expect(bands()[2]).toBe(before[2]);
  update(store, frame(5, 9));
  expect(bands().map((band) => band.lines.length)).toEqual([8, 1]);
  expect(bands().at(-1)?.grouped).toBe(false);
  expect(bands().flatMap((band) => band.lines)).toEqual(store.get(1).lines);
});

function mount(native: boolean) {
  const wire: string[] = [];
  const transport: NativeTransport = {
    send: (message) => wire.push(message),
    onEvent: (listen) => listen({ type: 'protocol', nodeId: 'root', patches: 1, textGrid: native }),
    onClose() {},
    close() {},
    simulate() {},
  };
  const store = new ScreenStore();
  update(store, frame(0));
  const root = render(
    <View>
      <NativeGrid.Provider value={native}>
        <Rows
          store={store}
          id={1}
          look={lookFor(DARK_TERMINAL, '#336699', undefined, undefined)}
          columns={8}
          cell={{ width: 8, height: 18, fontSize: 13 }}
        />
      </NativeGrid.Provider>
    </View>,
    transport,
  );
  const step = async (next: Frame) => {
    wire.length = 0;
    update(store, next);
    await flush();
    return wire.join('\n');
  };
  return { wire, root, step };
}

interface Operation {
  op: string;
  id: string;
  node?: { type: string; props: { lines: { text: string }[][] } };
}
function grids(message: string) {
  const { patch }: { patch: Operation[] } = JSON.parse(message);
  return patch.filter((op) => op.node?.type === 'textgrid');
}

test('cursor motion sends nothing, a dense 19-row repaint sends three sets and a split stays local', async () => {
  const { root, wire, step } = mount(true);
  try {
    await flush();
    expect(wire).toHaveLength(1);
    expect((wire[0]?.match(/"type":"textgrid"/g) ?? []).length).toBe(19);
    expect(grids(await step(frame(1, 19, [12])))).toHaveLength(1);
    expect(await step(frame(2, 19, []))).toBe('');
    await step(frame(3));
    await step(frame(4));
    const dense = grids(await step(frame(5)));
    expect(dense.map((op) => op.op)).toEqual(['set', 'set', 'set']);
    expect(dense.map((op) => op.node?.props.lines.length)).toEqual([8, 8, 3]);
    expect(dense[1]?.node?.props.lines[2]?.[1]).toMatchObject({
      text: '界',
      x: 1,
      width: 2,
      background: '#336699',
    });
    const split = grids(await step(frame(6, 19, [12])));
    expect(split).toHaveLength(8);
    expect(split.find((op) => op.op === 'set')?.id).toBe(dense[1]?.id);
    const edit = grids(await step(frame(7, 19, [12])));
    expect(edit).toHaveLength(1);
    expect(edit[0]?.node?.props.lines[0]?.[0]).toMatchObject({ text: '7', bold: true });
    expect(await step(frame(0, 19, []))).toBe('');
  } finally {
    root.unmount();
  }
});

test('older hosts always receive styled views through dense redraws and resizes', async () => {
  const { wire, root, step } = mount(false);
  try {
    await flush();
    expect(wire[0]).toContain('界');
    expect(wire[0]).not.toContain('"textgrid"');
    for (const next of [frame(1), frame(2), frame(3, 2), frame(4, 11)]) {
      const message = await step(next);
      expect(message).toContain('"patch"');
      expect(message).not.toContain('"textgrid"');
    }
  } finally {
    root.unmount();
  }
});
