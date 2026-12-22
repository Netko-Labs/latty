/** Paint the middle row with the same two guards, 12 ID bits and parity
 * the observer reads in a long desktop trial. Other rows are unchanged. */
import { indexOfTimes } from './markers.ts';
import { object, positive } from './validate.ts';

export const rate = 120;
export const writes = 10 * rate;
export const twoFramesMs = 2000 / rate;
const red = '#f62020';

function marker(id: number) {
  const rgb = [red];
  let ones = 0;
  for (let bit = 11; bit >= -1; bit--) {
    const set = bit < 0 ? ones & 1 : (id >> bit) & 1;
    rgb.push(set ? '#20f032' : '#2032f0');
    ones += set;
  }
  rgb.push(red);
  return rgb.map((background, i) => ({
    x: 11 + i * 10,
    width: 10,
    text: '          ',
    background,
  }));
}

export function recording(text: string) {
  const [mount, ...updates] = text.trimEnd().split('\n');
  const each = updates.length / 4;
  if (!mount || object(JSON.parse(mount)).type !== 'view' || !Number.isInteger(each) || each <= 12)
    throw new Error('Expected a complete grid recording from driver.tsx');
  // Time only the varying screen workload after its twelve warmups.
  const start = 3 * each + 12;
  let layout: string | undefined;
  let grouped = false;
  const full = updates.slice(start).map((line) => {
    const patch = object(JSON.parse(line)).patch;
    if (!Array.isArray(patch)) throw new Error('Expected a grid patch');
    const ids = new Set<string>();
    const rows: unknown[][] = [];
    const shape = patch.map((op) => {
      const { id, node, op: action } = object(op);
      const { type, props } = object(node);
      const { columns, lines } = object(props);
      if (
        action !== 'set' ||
        typeof id !== 'string' ||
        ids.has(id) ||
        type !== 'textgrid' ||
        columns !== 172 ||
        !Array.isArray(lines) ||
        !lines.length ||
        !lines.every(Array.isArray)
      )
        throw new Error('Expected a distinct 172-column grid per set');
      ids.add(id);
      rows.push(...lines);
      return [id, lines.length];
    });
    const middle = rows[21];
    if (!middle || rows.length !== 43) throw new Error('Expected a 43-row patch');
    const current = JSON.stringify(shape);
    if (layout !== undefined && layout !== current) throw new Error('Grid layout changed');
    layout = current;
    grouped = patch.length < 43;
    return (id: number) => {
      middle.splice(0, middle.length, ...marker(id));
      return JSON.stringify({ patch });
    };
  });
  // When several rows share a grid the original mount still has all the
  // single rows. Apply the recorded layout edits before starting the clock.
  // Standalone grid sets will be overwritten by the first full screen.
  const setup = grouped
    ? updates.slice(0, start).flatMap((line) => {
        const { patch } = object(JSON.parse(line));
        if (!Array.isArray(patch)) throw new Error('Missing setup patch');
        const gridsOnly = patch.every((op) => {
          const { op: action, node } = object(op);
          return action === 'set' && object(node).type === 'textgrid';
        });
        return gridsOnly ? [] : [JSON.stringify({ patch })];
      })
    : [];
  const frames = Array.from({ length: writes }, (_, id) => {
    const render = full[id % full.length];
    if (!render) throw new Error('Empty replay');
    return render(id);
  });
  return { mount, setup, frames };
}

export function delivered(display: unknown, starts: number[]) {
  const { keys, events, ratio, inactiveFrames, hz } = object(display);
  if (!Array.isArray(keys) || keys.length !== 0 || inactiveFrames !== 0 || hz !== rate)
    throw new Error('Playback requires an active 120 Hz window and no key events');
  if (starts.length !== writes) throw new Error('Missing scheduled writes');
  const scale = positive(ratio) / 1e6;
  const seen = indexOfTimes(events, 3, writes);
  if (!seen.size) throw new Error('No observed frame');
  return starts.map((start, id) => {
    if (!Number.isSafeInteger(start) || start <= (starts[id - 1] ?? 0))
      throw new Error('Out-of-order write times');
    const at = seen.get(id);
    if (at === undefined) return null;
    if (at < start) throw new Error('Marker preceded its write');
    return (at - start) * scale;
  });
}
