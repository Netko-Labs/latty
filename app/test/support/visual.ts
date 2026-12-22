export const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export function visual(count = 6, frames = 24, both = false) {
  const offset = (both ? 3 : 2) * (count + 1);
  const keys = range(offset)
    .filter((i) => i % (count + 1) !== 0)
    .map((i) => [i, i * 100]);
  const events = range(offset + frames * 3.5)
    .filter((i) => i !== offset + 2)
    .map((i) => [i, i * 100 + 30, i * 100 + 33]);
  function phase(first: number, n: number, hz: number) {
    const times = range(n).map((i) => 100 * (first + i) + 10);
    return {
      data: {
        first,
        starts: times,
        received: times,
        sent: times.map((t) => t + 1),
        hz,
        bytes: 1024,
      },
      stats: { cpuMs: 4, rssMiB: 15 },
    };
  }
  return {
    count,
    frames,
    readyMs: 40,
    display: { keys, events, ratio: 1e6, hz: 120, inactiveFrames: 0 },
    cases: {
      keys: phase(1, count, 0),
      busy: phase(count + 2, count, 0),
      ...(both ? { busy120: phase(2 * (count + 1) + 1, count, 0) } : {}),
      rows: phase(offset, frames, 60),
      screen: phase(offset + frames, frames, 60),
      fast: phase(offset + frames * 2, frames * 1.5, 120),
    },
  };
}
