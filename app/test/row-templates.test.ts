import { expect, test } from 'bun:test';
import { applyFrame, EMPTY_SCREEN, parseEngineLine, type Span } from '../lib/screen.ts';

const source: { y: number; spans: [Span, Span] } = {
  y: 2,
  spans: [
    { x: 0, w: 1, s: 'a', fg: '#123456', sel: true },
    { x: 1, w: 2, s: '界', b: true, u: true, underline: 'curly' },
  ],
};

function decode(...lines: unknown[]) {
  const message = parseEngineLine(
    JSON.stringify({ t: 'frame', rows: 10, cols: 3, cursor: {}, lines }),
  );
  if (message?.t !== 'frame') throw new Error('Expected a frame');
  return message.frame;
}

test('partial updates can share styling with an earlier line in the same frame', () => {
  const frame = decode(
    source,
    { y: 6, like: 0, texts: ['b', '界'] },
    { y: 7, like: 0, texts: ['c', '👨‍👩‍👧'] },
  );
  const saved = applyFrame(EMPTY_SCREEN, frame);
  expect(saved.lines[2]).toEqual(source.spans);
  expect(saved.lines[6]).toEqual([{ ...source.spans[0], s: 'b' }, source.spans[1]]);
  expect(saved.lines[7]?.[1]).toEqual({ ...source.spans[1], s: '👨‍👩‍👧' });
  expect(saved.lines[2]?.[1]).toBe(saved.lines[6]?.[1]);
  const repeat = applyFrame(saved, decode({ y: 6, spans: saved.lines[6] }));
  expect(repeat).toBe(saved);
});

test('template references are local, backward, complete, and never chained', () => {
  const reuse = { y: 8, like: 0, texts: ['b', '界'] };
  expect(decode(source, reuse, { ...reuse, like: 1 }).lines).toHaveLength(2);
  expect(decode(reuse).lines).toEqual([]);
  for (const like of [1, 0.5, -1, 65536, '0', null, []]) {
    expect(decode(source, { ...reuse, like }).lines).toEqual([source]);
  }
  for (const texts of [null, ['x'], ['x', 'y', 'z'], ['b', false], {}, 'xy']) {
    expect(decode(source, { ...reuse, texts }).lines).toEqual([source]);
  }
  const bad = { ...source, spans: [...source.spans, { x: 3, w: 2, s: 'past the end' }] };
  expect(decode(bad, reuse).lines).toEqual([source]);
  expect(decode(null, source, reuse).lines).toEqual([source]);
  expect(decode(null, source, { ...reuse, like: 1 }).lines).toHaveLength(2);
});
