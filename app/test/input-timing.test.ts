import { describe, expect, test } from 'bun:test';
import {
  contrast,
  INPUTS,
  inputLaunch,
  inputMode,
  inputPlan,
  PHASES,
  paired,
  penalties,
  student,
} from '../../scripts/bench/terminals/input-timing.ts';

const TICK_NS = 125 / 3;
const ticks = (ms: number) => Math.round((ms * 1e6) / TICK_NS);

/** Each input is read `read` ms after its post and shown `show` ms after that. */
function sample(round: number, read: (phase: string) => number, show = 10) {
  const mode = inputMode(round);
  const events: number[][] = [];
  const keys: number[][] = [];
  const cases: Record<string, unknown> = {};
  let now = 1000;
  let id = 0;
  for (const phase of inputPlan(mode) ?? []) {
    const began = now;
    events.push([id, ticks(now), ticks(now + 1)]);
    const first = ++id;
    const received: number[] = [];
    for (let i = 0; i < INPUTS; i++, id++) {
      now += 60;
      keys.push([id, ticks(now)]);
      // The first input is slow everywhere, and must not count.
      const at = now + read(phase) + (i === 0 ? 30 : 0);
      received.push(ticks(at));
      now = at + show;
      events.push([id, ticks(now), ticks(now + 1)]);
    }
    const writes = phase.endsWith('-120') ? Math.floor(((now - began) * 120) / 1000) : 0;
    const backgroundStarts = Array.from({ length: writes }, (_, i) =>
      ticks(began + (i * 1000) / 120),
    );
    cases[phase] = { data: { first, received, sent: received, backgroundStarts } };
    now += 200;
  }
  const display = { ratio: TICK_NS, events, keys, inactiveFrames: 0 };
  return { mode, count: INPUTS, cases, display };
}

describe('input timing', () => {
  test('every phase runs once a launch, and in every position over eight', () => {
    const plans = PHASES.map((_, round) => inputPlan(inputMode(round)) ?? []);
    for (const phase of PHASES)
      expect(new Set(plans.map((plan) => plan.indexOf(phase))).size).toBe(PHASES.length);
    expect(inputPlan('steady')).toBeUndefined();
    expect(inputPlan(inputMode(1, ['keys-120', 'drag-120']))).toHaveLength(2);
    expect(() => inputPlan('input keys-rest,keys-rest')).toThrow();
    expect(() => inputPlan('input taps-rest')).toThrow();
  });

  test('splits an input where the program reads it and drops the first', () => {
    const launch = inputLaunch(sample(3, (phase) => (phase === 'drag-120' ? 6 : 2)));
    expect(launch['drag-120']?.toProgram).toHaveLength(INPUTS - 1);
    for (const value of launch['drag-120']?.toProgram ?? []) expect(value).toBeCloseTo(6, 3);
    for (const value of launch['keys-120']?.toProgram ?? []) expect(value).toBeCloseTo(2, 3);
    for (const value of launch['drag-120']?.total ?? []) expect(value).toBeCloseTo(16, 3);
  });

  test('charges an input only for what output adds beyond quick keys', () => {
    const read = (phase: string) => {
      const output = phase.endsWith('-120');
      if (phase.startsWith('wheel')) return output ? 9 : 4;
      return output ? 3 : 2;
    };
    const { lone, wheel } = penalties(
      [0, 1, 2].map((round) => inputLaunch(sample(round, read))),
      'toProgram',
    );
    expect(wheel.mean).toBeCloseTo(4, 3);
    expect(wheel.positive).toBe(3);
    expect(lone.mean).toBeCloseTo(0, 3);
  });

  test('compares two builds round by round', () => {
    const build = (read: number) => [0, 1].map((round) => inputLaunch(sample(round, () => read)));
    expect(paired(build(5), build(3), 'lone-120', 'toProgram').mean).toBeCloseTo(-2, 3);
    expect(() => paired(build(5), build(3).slice(1), 'lone-120', 'total')).toThrow();
  });

  test('rejects lost focus, missing inputs and the wrong load', () => {
    const good = () => sample(0, () => 2);
    const unfocused = good();
    unfocused.display.inactiveFrames = 1;
    expect(() => inputLaunch(unfocused)).toThrow('in front');
    const missing = good();
    missing.display.keys.pop();
    expect(() => inputLaunch(missing)).toThrow('Missing input');
    const slow = good();
    const { data } = slow.cases['keys-120'] as { data: { backgroundStarts: number[] } };
    data.backgroundStarts = data.backgroundStarts.filter((_, i) => i % 2 === 0);
    expect(() => inputLaunch(slow)).toThrow('Hz');
    const { data: rest } = slow.cases['keys-rest'] as { data: { backgroundStarts: number[] } };
    rest.backgroundStarts = [1, 2];
    expect(() => inputLaunch(slow)).toThrow();
  });

  test('uses the t distribution for few launches', () => {
    for (const [df, value] of [
      [5, 2.571],
      [11, 2.201],
      [23, 2.069],
    ] as const)
      expect(student(df)).toBeCloseTo(value, 2);
    const { low, high } = contrast([1, 2, 3, 4, 5, 6]);
    expect(low).toBeCloseTo(1.537, 2);
    expect(high).toBeCloseTo(5.463, 2);
  });
});
