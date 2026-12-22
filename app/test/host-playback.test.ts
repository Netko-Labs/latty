import { expect, test } from 'bun:test';
import { playbackResults } from '../../scripts/bench/terminals/host-results.ts';
import { delivered, recording, writes } from '../../scripts/bench/terminals/playback.ts';

function sample() {
  const update = {
    patch: Array.from({ length: 43 }, (_, id) => ({
      op: 'set',
      id: String(id),
      node: { type: 'textgrid', props: { columns: 172, lines: [[{ text: 'host' }]] } },
    })),
  };
  const lines = Array<string>(13 * 4).fill('{}');
  lines[lines.length - 1] = JSON.stringify(update);
  return [JSON.stringify({ type: 'view' }), ...lines].join('\n');
}

test('host playback keeps the surrounding updates and encodes every rapid marker without wrapping', () => {
  const wire = sample();
  const { setup, frames } = recording(wire);
  expect(setup).toEqual([]);
  expect(frames).toHaveLength(1200);
  for (const id of [0, 1, 511, 512, 1199]) {
    const parsed = JSON.parse(frames[id] ?? '');
    const middle = parsed.patch[21].node.props.lines[0];
    expect(middle).toHaveLength(15);
    expect(middle[0]).toMatchObject({ x: 11, width: 10, background: '#f62020' });
    expect(middle[14]).toMatchObject({ x: 151, width: 10, background: '#f62020' });
    const bits: number[] = middle
      .slice(1, -1)
      .map((cell: { background: string }) => Number(cell.background === '#20f032'));
    expect(bits.reduce((n, v) => n + v, 0) % 2).toBe(0);
    expect(Number.parseInt(bits.slice(0, 12).join(''), 2)).toBe(id);
    expect(parsed.patch[20].node.props.lines).toEqual([[{ text: 'host' }]]);
  }
  expect(() => recording(wire.replace('"columns":172', '"columns":80'))).toThrow();
  expect(() => recording(wire.slice(0, 100))).toThrow();
});

function groupedRecording(heights: number[]) {
  const batch = (counts: number[]) =>
    JSON.stringify({
      patch: counts.map((height, i) => ({
        op: 'set',
        id: String(i),
        node: {
          type: 'textgrid',
          props: {
            columns: 172,
            lines: Array.from({ length: height }, (_, row) => [{ text: `${i}/${row}` }]),
          },
        },
      })),
    });
  const lines = Array<string>(14 * 4).fill('{"patch":[]}');
  lines[0] = batch([1]);
  lines[1] = '{"patch":[{"op":"remove","id":"9"}]}';
  lines[lines.length - 2] = batch([8, 8, 8, 8, 8, 3]);
  lines[lines.length - 1] = batch(heights);
  return [JSON.stringify({ type: 'view' }), ...lines].join('\n');
}

test('playback restores joined grids and marks only the middle row inside the third grid', () => {
  const input = groupedRecording([8, 8, 8, 8, 8, 3]);
  const { setup, frames } = recording(input);
  expect(setup).toEqual(['{"patch":[{"op":"remove","id":"9"}]}']);
  const rows = JSON.parse(frames[1199] ?? '').patch[2].node.props.lines;
  expect(rows[4]).toEqual([{ text: '2/4' }]);
  expect(rows[5]).toHaveLength(15);
  expect(rows[5][0].background).toBe('#f62020');
  expect(rows[6]).toEqual([{ text: '2/6' }]);
  expect(() => recording(groupedRecording([8, 8, 8, 8, 8, 2]))).toThrow('43-row');
  expect(() => recording(groupedRecording([8, 8, 7, 9, 8, 3]))).toThrow('layout changed');
  expect(() => recording(input.replaceAll('"id":"2"', '"id":"3"'))).toThrow('distinct');
  expect(() => recording(input.replace('{"patch":[]}', '{}'))).toThrow('setup patch');
});

test('presentation matching preserves gaps, rejects wrong clocks and requires a foreground window', () => {
  const starts = Array.from({ length: writes }, (_, i) => i * 10 + 1);
  const display = {
    hz: 120,
    keys: [],
    events: [
      [0, 4, 6],
      [1199, 11997, 11998],
    ],
    ratio: 1e6,
    inactiveFrames: 0,
  };
  const trace = delivered(display, starts);
  expect(trace.filter((v) => v !== null)).toEqual([3, 6]);
  expect(trace[1]).toBeNull();
  expect(() => delivered({ ...display, inactiveFrames: 1 }, starts)).toThrow();
  expect(() => delivered({ ...display, hz: 60 }, starts)).toThrow();
  expect(() => delivered({ ...display, keys: [[1, 2]] }, starts)).toThrow();
  expect(() => delivered({ ...display, events: [[1, 3, 4]] }, starts)).toThrow();
  expect(() => delivered({ ...display, events: [] }, starts)).toThrow();
  expect(() => delivered(display, starts.slice(1))).toThrow();
  expect(() => delivered(display, starts.with(5, 1))).toThrow();
  expect(() => delivered(display, starts.with(5, Number.NaN))).toThrow();
  expect(() => delivered({ ...display, ratio: 0 }, starts)).toThrow();
});

test('host archive preserves unseen writes and cross-checks its clocks and counters', () => {
  const schedule = (origin: number) => ({
    origin,
    starts: Array.from({ length: writes }, (_, i) => origin + (i + 1) * 1000),
    missed: [],
  });
  const visual = schedule(20);
  const digest = 'b'.repeat(64);
  const trial = {
    start: '2026-12-19T02:00:00.000Z',
    sources: { binary: digest, recording: digest, counter: digest, observer: digest },
    cpuModel: 'test',
    system: 'test',
    bun: '1.5',
    rate: 120,
    writes,
    visual,
    cpu: schedule(2000000),
    display: {
      ratio: 1e9 / 120000,
      hz: 120,
      keys: [],
      events: [[0, 1500, 1600]],
      inactiveFrames: 0,
    },
    stats: {
      elapsedMs: 10121,
      cpuMs: 1200,
      byProcess: [1200],
      instructionsByProcess: [20000000],
      cyclesByProcess: [3230000],
      rssMiB: 80,
      rssByProcessMiB: [80],
      footprintByProcessMiB: [121],
      peakFootprintByProcessMiB: [122],
    },
    visible: 1,
    withinTwoFrames: 1,
    cpuMsPerSecond: 120,
    medianMs: 4,
    p95Ms: 4,
  };
  expect(playbackResults([trial])[0]).toMatchObject({
    visible: 1,
    visibleHz: 0.1,
    sent: 1200,
    withinTwoFrames: 1,
    medianMs: 4,
    rssMiB: 80,
    instructionsPerSecond: 2e6,
    cyclesPerSecond: 323000,
  });
  expect(() => playbackResults([trial, trial])).toThrow('out-of-order');
  expect(() =>
    playbackResults([trial, { ...trial, start: '2026-12-19T02:02:00.000Z', system: 'different' }]),
  ).toThrow('inputs changed');
  expect(() => playbackResults([{ ...trial, visible: 1200 }])).toThrow('disagrees');
  // The first write occurred at tick 1,020. Two 120 Hz periods are
  // exactly 2,000 ticks here. The older arithmetic missed that tie.
  const deadlineMs = 1000 / 60;
  const tie = {
    ...trial,
    display: { ...trial.display, events: [[0, 3020, 3022]] },
    medianMs: deadlineMs,
    p95Ms: deadlineMs,
  };
  expect(playbackResults([{ ...tie, withinTwoFrames: 0 }])[0]?.withinTwoFrames).toBe(1);
  expect(playbackResults([{ ...tie, deadlineMs }])[0]?.withinTwoFrames).toBe(1);
  expect(() => playbackResults([{ ...tie, deadlineMs, withinTwoFrames: 0 }])).toThrow('disagrees');
  expect(() => playbackResults([{ ...tie, deadlineMs: 17 }])).toThrow('disagrees');
  expect(() => playbackResults([{ ...trial, cpu: visual }])).toThrow('overlap');
  expect(() => playbackResults([{ ...trial, visual: { ...visual, missed: [1] } }])).toThrow(
    'late write',
  );
  expect(() => playbackResults([{ ...trial, stats: { ...trial.stats, byProcess: [33] } }])).toThrow(
    'counters',
  );
});
