/** Rank one completed desktop experiment by a single measurement.
 * bun scripts/bench/terminals/rank.ts trials.ndjson [visible|within|p50|p95|gap|gap99|complete|key|busy|busy120|cpu|rss]
 * Use the same input for each ranking. The capture-free CPU phase and
 * the observed 120 Hz phase measure different work. */
import { readReport } from './archive.ts';
import { backgroundHz, indexOfTimes, scheduledFrames } from './markers.ts';
import { headline, type Metric, median, p95, summarize } from './metrics.ts';
import { object, positive } from './validate.ts';

const axes = {
  visible: 'observed IDs per scheduled second',
  within: 'percent of all writes visible within 16.67 ms',
  p50: 'median delay for observed IDs (ms)',
  p95: 'p95 delay for observed IDs (ms)',
  gap: 'p95 time between observed updates (ms)',
  gap99: 'p99 time between observed updates (ms)',
  complete: 'blocks with all 120 scheduled IDs observed',
  key: 'median idle key delay (ms)',
  busy: 'median key delay during output (ms)',
  busy120: 'median key delay during 120 Hz output (ms)',
  cpu: 'app CPU time (ms/s)',
  rss: 'app RSS (MiB)',
};

type Axis = keyof typeof axes;

function axis(name: string): name is Axis {
  return Object.hasOwn(axes, name);
}

function value(metrics: Record<string, Metric>, key: string) {
  const metric = metrics[key];
  if (!metric) throw new Error(`Missing ${key} measurement`);
  return metric;
}

// A new launch starts a new timeline. Measure the gap even if several
// scheduled IDs were missed. Never divide it by the ID difference.
export function observedIntervals(trial: unknown) {
  const { cases, display, frames } = object(trial);
  const first = positive(object(object(object(cases).fast).data).first);
  const { events, ratio } = object(display);
  const ms = positive(ratio) / 1e6;
  if (frames !== 24 && frames !== 120 && frames !== 800)
    throw new Error('Invalid visual frame count');
  const writes = frames * 1.5;
  const times = indexOfTimes(events, 3, first + writes);
  const gaps: number[] = [];
  let previous: number | undefined;
  let longest = 0,
    streak = 0,
    complete = 0;
  for (let i = 0; i < writes; i++) {
    const at = times.get(i + first);
    if (at === undefined) {
      streak = 0;
      continue;
    }
    // A complete block starts at a scheduled boundary. A continuous
    // sequence may cross that boundary, but never a new launch.
    if (previous !== undefined) gaps.push(ms * (at - previous));
    previous = at;
    longest = Math.max(longest, ++streak);
    if ((i + 1) % 120 === 0 && streak >= 120) complete++;
  }
  // A quick or 1.5 second trace has no comparable ten-block score.
  return { gaps, longest, complete: writes === 1200 ? complete : null };
}

export function observedGaps(trial: unknown) {
  return observedIntervals(trial).gaps;
}

export function ranking(input: unknown, by = 'visible') {
  if (!axis(by)) throw new Error(`Choose one of ${Object.keys(axes).join(', ')}`);
  const { mode, cols, rows, rounds, trials, builds } = object(input);
  if (
    typeof mode !== 'string' ||
    !mode.includes('visual') ||
    !mode.includes('load120') ||
    !Array.isArray(trials)
  )
    throw new Error('Compare a completed visual run with --steady');
  const metrics = summarize(input);
  const both = mode.includes('busy-both');
  if (by === 'busy120' && !both && backgroundHz(mode) !== 120)
    throw new Error('Use --busy-hz=120 or --busy-hz=both for 120 Hz typing');
  const frames = scheduledFrames(mode);
  const sent = (positive(rounds) * frames * 3) / 2;
  const hz = positive(object(object(trials[0]).display).hz);
  for (const raw of trials) {
    const trial = object(raw);
    const build = object(object(builds)[String(trial.program)]);
    if (build.version !== trial.version) throw new Error('Build version disagrees with trial');
  }
  const values = Object.entries(metrics).map(([program, group]) => {
    const count = (key: string) => headline(key, value(group, key), frames).n;
    const middle = (key: string) => value(group, key).median;
    const seen = count('fastSeen');
    const windows = trials.filter((t) => object(t).program === program).map(observedIntervals);
    const gaps = windows.flatMap((w) => w.gaps);
    if ((by === 'gap' || by === 'gap99') && !gaps.length)
      throw new Error('Need two visible IDs in the same launch');
    const complete = windows.some((w) => w.complete === null)
      ? null
      : windows.reduce((total, w) => total + (w.complete ?? 0), 0);
    if (by === 'complete' && complete === null)
      throw new Error('Use --long-visual for complete blocks');
    return {
      program,
      seen,
      visible: (120 * seen) / sent,
      within: (100 * count('fastWithin')) / sent,
      p50: middle('fastMs'),
      p95: value(group, 'fastMs').p95,
      gap: gaps.length ? p95(gaps) : null,
      medianGap: gaps.length ? median(gaps) : null,
      gap99: gaps.length
        ? (gaps.toSorted((a, b) => a - b)[Math.ceil(0.99 * gaps.length) - 1] ?? null)
        : null,
      complete,
      longest: Math.max(...windows.map((w) => w.longest)),
      key: middle('keysMs'),
      busy: middle('busyMs'),
      busy120: both
        ? middle('busy120Ms')
        : backgroundHz(mode) === 120
          ? middle('busyMs')
          : undefined,
      cpu: middle('load120CpuPerSecond'),
      rss: middle('load120MiB'),
    };
  });
  const higher = by === 'visible' || by === 'within' || by === 'complete';
  const direction = higher ? -1 : 1;
  values.sort((a, b) => direction * (positive(a[by], true) - positive(b[by], true)));
  // Exact ties share their place. Only round values for printing.
  let place = 0;
  const results = values.map((row, i) => {
    if (values[i - 1]?.[by] !== row[by]) place = i + 1;
    return { place, ...row };
  });
  return { cols, rows, rounds, sent, hz, busyHz: backgroundHz(mode), metric: axes[by], results };
}

if (import.meta.main) {
  const [, , path, by] = Bun.argv;
  if (!path) throw new Error('Pass a completed JSON or NDJSON report');
  const report = ranking(await readReport(path), by);
  const { cols, rows, rounds, sent, hz, metric, results } = report;
  console.log(
    `${cols} × ${rows}, ${hz} Hz display, ${rounds} launches and ${sent} writes per terminal`,
  );
  console.log(`Ranked by ${metric}`);
  console.table(
    results.map((row) => ({
      rank: row.place,
      program: row.program,
      seen: row.seen,
      'seen/s': row.visible.toFixed(2),
      '≤16.67 ms': `${row.within.toFixed(2)}%`,
      'p50 ms': row.p50.toFixed(2),
      'p95 ms': row.p95.toFixed(2),
      'p95 gap ms': row.gap?.toFixed(2) ?? '—',
      'p99 gap ms': row.gap99?.toFixed(2) ?? '—',
      ...(row.complete === null
        ? {}
        : { 'full blocks': `${row.complete}/${sent / 120}`, longest: row.longest }),
      'key ms': row.key.toFixed(2),
      [`busy ${report.busyHz} Hz ms`]: row.busy.toFixed(2),
      ...(row.busy120 !== undefined && report.busyHz === 60
        ? { 'busy 120 Hz ms': row.busy120.toFixed(2) }
        : {}),
      'CPU ms/s': row.cpu.toFixed(1),
      'RSS MiB': row.rss.toFixed(1),
    })),
  );
}
