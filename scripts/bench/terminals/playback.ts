/** Paint the middle row with the same two guards, 12 ID bits and parity
 * the observer reads in a long desktop trial. Other rows are unchanged. */
import { indexOfTimes } from './markers.ts';
import { object, positive } from './validate.ts';

export const rate = 120;
export const writes = 10 * rate;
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
  // Only the varying screen workload. Drop its twelve warmups.
  const full = updates.slice(3 * each + 12).map((line) => {
    const patch: unknown = object(JSON.parse(line)).patch;
    if (!Array.isArray(patch) || patch.length !== 43) throw new Error('Expected a 43-row patch');
    const rows = patch.map((op) => {
      const { node, op: action } = object(op);
      const { type, props } = object(node);
      const row = object(props);
      if (
        action !== 'set' ||
        type !== 'textgrid' ||
        row.columns !== 172 ||
        !Array.isArray(row.lines) ||
        row.lines.length !== 1
      )
        throw new Error('Expected one 172-column grid per set');
      return row;
    });
    return (id: number) => {
      const middle = rows[21];
      if (!middle) throw new Error('Missing middle row');
      middle.lines = [marker(id)];
      return JSON.stringify({ patch });
    };
  });
  const frames = Array.from({ length: writes }, (_, id) => {
    const render = full[id % full.length];
    if (!render) throw new Error('Empty replay');
    return render(id);
  });
  return { mount, frames };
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
