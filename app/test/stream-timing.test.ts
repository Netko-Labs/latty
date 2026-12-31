import { describe, expect, test } from 'bun:test';
import {
  pairedStreams,
  parseStreams,
  STREAM_FRAMES,
  STREAMS,
  streamLaunch,
  streamMode,
  streamPlan,
} from '../../scripts/bench/terminals/stream-timing.ts';

const TICK_NS = 125 / 3;
const ticks = (ms: number) => Math.round((ms * 1e6) / TICK_NS);
const REFRESH = 1000 / 120;

/** Every update appears 12 ms after its write, except those `skips` names. */
function sample(round: number, skips: (phase: string, frame: number) => boolean) {
  const mode = streamMode(round);
  const events: number[][] = [];
  const keys: number[][] = [];
  const cases: Record<string, unknown> = {};
  for (const [group, phase] of (streamPlan(mode) ?? []).entries()) {
    const began = 1000 + group * 5000;
    const first = group * STREAM_FRAMES;
    const starts = Array.from({ length: STREAM_FRAMES }, (_, i) => ticks(began + i * REFRESH));
    for (let i = 0; i < STREAM_FRAMES; i++) {
      const at = began + i * REFRESH + 12;
      if (!skips(phase, i)) events.push([first + i, ticks(at), ticks(at + 1)]);
    }
    for (let at = began + 112; phase !== 'still' && at < began + 4400; at += 9)
      keys.push([first, ticks(at)]);
    const stats = {
      elapsedMs: 5000,
      cpuMs: 1500,
      byProcess: [500, 1000, 0],
      instructionsByProcess: [1e9, 5e9, 0],
    };
    const data = {
      first,
      starts,
      wheel: phase === 'scroll' ? 200 : 0,
      drag: phase === 'drag' ? 300 : 0,
    };
    cases[phase] = { data, stats };
  }
  const display = { ratio: TICK_NS, events, keys, inactiveFrames: 0 };
  const processes = ['driver', 'gui', 'engine'];
  return { mode, count: 0, frames: STREAM_FRAMES, processes, cases, display };
}

describe('stream timing', () => {
  test('counts missed updates and stalls in the scored part alone', () => {
    // Two updates in a row leave a gap of three refreshes. The lead and the tail never count.
    const launch = streamLaunch(
      sample(1, (phase, i) => phase === 'scroll' && [5, 200, 201, 300, 535].includes(i)),
    );
    expect(launch.still).toMatchObject({ missed: 0, stalls: 0 });
    expect(launch.scroll?.missed).toBeCloseTo((100 * 3) / 468);
    expect(launch.scroll?.stalls).toBeCloseTo(120 / 468);
    expect(launch.drag?.delay).toBeCloseTo(12, 3);
  });

  test('reports CPU per second for the app and its host', () => {
    expect(streamLaunch(sample(0, () => false)).drag).toMatchObject({
      appCpu: 300,
      hostCpu: 200,
      hostInstructions: 1000,
    });
  });

  test('puts every phase in every place', () => {
    const plans = Array.from({ length: 6 }, (_, round) => streamPlan(streamMode(round)) ?? []);
    for (const place of [0, 1, 2])
      for (const phase of STREAMS)
        expect(plans.filter((plan) => plan[place] === phase)).toHaveLength(2);
  });

  test('refuses a launch whose events or rate went wrong', () => {
    const quiet = sample(0, () => false);
    quiet.display.keys = [];
    expect(() => streamLaunch(quiet)).toThrow('Wrong events during');

    const stray = sample(0, () => false);
    for (const { data } of Object.values(stray.cases) as { data: { drag: number } }[])
      data.drag = 1;
    expect(() => streamLaunch(stray)).toThrow('Wrong events during');

    const slow = sample(0, () => false);
    for (const { data } of Object.values(slow.cases) as { data: { starts: number[] } }[])
      data.starts = data.starts.map((at, i) => at + ticks(i * 0.2));
    expect(() => streamLaunch(slow)).toThrow('expected 120');

    const behind = sample(0, () => false);
    behind.display.inactiveFrames = 1;
    expect(() => streamLaunch(behind)).toThrow('not in front');
  });

  test('pairs launches by round', () => {
    const before = [0, 1, 2].map((round) => streamLaunch(sample(round, () => false)));
    const after = [0, 1, 2].map((round) =>
      streamLaunch(sample(round, (phase, i) => phase === 'drag' && i >= 100 && i < 110 + round)),
    );
    expect(pairedStreams(before, after, 'drag', 'missed').mean).toBeCloseTo((100 * 11) / 468);
    expect(pairedStreams(before, after, 'scroll', 'missed')).toMatchObject({
      mean: 0,
      positive: 0,
    });
    expect(() => pairedStreams(before, after.slice(1), 'drag', 'missed')).toThrow('Unpaired');
  });

  test('knows its phases', () => {
    expect(parseStreams('drag,still')).toEqual(['drag', 'still']);
    for (const list of ['drag,drag', 'wheel', '']) expect(() => parseStreams(list)).toThrow();
    expect(streamPlan('input keys-120')).toBeUndefined();
  });
});
