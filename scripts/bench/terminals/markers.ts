/** Match each write or key to the first visible marker with its ID. */

import type { Series } from './metrics.ts';
import { numbers, object, positive } from './validate.ts';

export function indexOfTimes(data: unknown, width: number, limit: number): Map<number, number> {
  if (!Array.isArray(data)) throw new Error('Missing observer samples');
  const times = new Map<number, number>();
  let lastID = -1,
    lastTime = 0;
  for (const tuple of data) {
    const [id = -1, time = 0, arrival = time] = numbers(tuple, width, true);
    if (
      !Number.isSafeInteger(id) ||
      id <= lastID ||
      id >= limit ||
      time <= lastTime ||
      time > arrival
    )
      throw new Error(
        `Invalid observer ordering at ID ${id}/${limit}, tick ${time}, arrival ${arrival}. Previous ID ${lastID}, tick ${lastTime}.`,
      );
    times.set(id, time);
    lastID = id;
    lastTime = time;
  }
  return times;
}

/** The 120 Hz stream has 1.5 times as many writes as each 60 Hz stream. */
export function scheduledFrames(mode: string) {
  if (mode.includes('long-visual')) {
    if (mode.includes('quick')) throw new Error('Long samples cannot be quick');
    return 800;
  }
  return mode.includes('quick') ? 24 : 120;
}

/** Earlier probes always targeted 60 Hz and may have recorded just a count. */
export function backgroundHz(mode: string) {
  return mode.split(' ').includes('busy120') ? 120 : 60;
}

/** Aligned to the original writes so a missed marker never moves a later
 * update into its slot. Collect only when building the interactive report. */
export type Traces = Partial<Record<'fast' | 'screen', (number | null)[]>>;

export function visualSeries(trial: unknown, traces?: Traces): Series {
  const { count, frames, cases, display } = object(trial);
  const n = positive(count),
    length = positive(frames);
  if (!((n === 6 && length === 24) || (n === 30 && (length === 120 || length === 800))))
    throw new Error('Invalid visual sample counts');
  const raw = object(display);
  if (raw.inactiveFrames !== 0)
    throw new Error('The terminal was not in front for every displayed marker');
  const ms = positive(raw.ratio) / 1e6;
  const groups = object(cases).busy120 ? 3 : 2;
  const offset = groups * (n + 1);
  const fast = (length * 3) / 2;
  const presented = indexOfTimes(raw.events, 3, offset + length * 2 + fast);
  const posted = indexOfTimes(raw.keys, 2, offset);
  const keyGroups = [
    ['keys', 1, n, 0],
    ['busy', n + 2, n, 0],
    ['busy120', 2 * (n + 1) + 1, n, 0],
  ] as const;
  const typing = keyGroups.slice(0, groups);
  if (typing.some(([, start]) => !presented.has(start - 1)) || posted.size !== groups * n)
    throw new Error('Missing calibration markers or targeted key posts');
  const result: Series = {};
  for (const [name, start, amount, hz] of [
    ...typing,
    ['rows', offset, length, 60],
    ['screen', offset + length, length, 60],
    ['fast', offset + length * 2, fast, 120],
  ] as const) {
    let trace: (number | null)[] | undefined;
    if (traces && (name === 'fast' || name === 'screen')) {
      trace = [];
      traces[name] = trace;
    }
    const phase = object(object(cases)[name]);
    const data = object(phase.data);
    if (hz && data.hz !== hz) throw new Error('Unexpected target rate');
    if (data.first !== start) throw new Error('Unexpected marker range');
    const begins = numbers(hz ? data.starts : data.received, amount);
    const sent = numbers(data.sent, amount);
    // Early archives only counted repaints. An average of 60 Hz can
    // hide a burst after every key and a long gap before the next one.
    if ((name === 'busy' || name === 'busy120') && data.backgroundStarts !== undefined) {
      const starts = numbers(data.backgroundStarts, positive(data.background));
      if (
        starts.length < 2 ||
        positive(starts[0]) > positive(begins[0]) ||
        positive(starts.at(-1)) > positive(begins.at(-1))
      )
        throw new Error('Background writes must occur during the busy phase');
      result[`${name}BackgroundIntervalMs`] = starts.slice(1).map((time, i) => {
        const gap = time - positive(starts[i]);
        if (gap <= 0) throw new Error('Out-of-order background writes');
        return ms * gap;
      });
    }
    const delays: number[] = [],
      toPty: number[] = [],
      echo: number[] = [],
      intervals: number[] = [];
    for (const [i, at] of begins.entries()) {
      const id = start + i;
      const end = sent[i] ?? -1;
      if (at > end || at < (sent[i - 1] ?? 0)) throw new Error('Inconsistent PTY clock');
      const visible = presented.get(id);
      if (hz && i > 0) intervals.push(ms * (at - (begins[i - 1] ?? 0)));
      if (!visible && hz) {
        trace?.push(null);
        continue;
      }
      const origin = hz ? at : posted.get(id);
      if (!origin || !visible || origin > at || at > visible)
        throw new Error('Missing key acknowledgment or inconsistent presentation time');
      const delay = ms * (visible - origin);
      delays.push(delay);
      trace?.push(delay);
      if (!hz) {
        toPty.push(ms * (at - origin));
        echo.push(ms * (visible - at));
      }
    }
    if (!delays.length) throw new Error('No visible updates');
    result[`${name}Ms`] = delays;
    if (name === 'keys') {
      result.firstKeyMs = delays.slice(0, 1);
      result.laterKeysMs = delays.slice(1);
    }
    if (hz) {
      result[`${name}Seen`] = [(100 * delays.length) / amount];
      // Count a scheduled packet only when its own marker was observed
      // within 1/60 s of the write. Late and unseen IDs both miss this target.
      // Compare in ms. Multiplying a 400,000-tick tie on a 24 MHz clock
      // by 60 rounds up to 1000.0000000000001 and loses the observation.
      const within = delays.filter((delay) => delay <= 1000 / 60).length;
      result[`${name}Within`] = [(100 * within) / amount];
      if (
        hz === 120 &&
        ('load120' in object(cases) || 'footprintByProcessMiB' in object(phase.stats))
      ) {
        result.fastOneFrameWithin = [
          (100 * delays.filter((delay) => delay <= 1000 / hz).length) / amount,
        ];
      }
      result[`${name}IntervalMs`] = intervals;
      result[`${name}CpuPerSecond`] = [(positive(object(phase.stats).cpuMs, true) * hz) / amount];
    } else {
      result[`${name}PtyMs`] = toPty;
      result[`${name}EchoMs`] = echo;
    }
  }
  return result;
}
