/** Rebuild the ten-second maps from the same evidence as the ranking CLI. */
import { join } from 'node:path';
import { readReport } from './archive.ts';
import { binary, fingerprint, requireMatch } from './cohort.ts';
import { type Traces, visualSeries } from './markers.ts';
import { median, p95, summarize } from './metrics.ts';
import { ROOT } from './programs.ts';
import { ranking } from './rank.ts';
import { object, positive } from './validate.ts';

const folder = join(ROOT, 'docs/benchmarks');
export const page = join(folder, 'host-120.html');
const partners = ['aot', 'ghostty', 'alacritty', 'wezterm', 'rio'];

const archives = [
  'app-wide-2026-12-19',
  'app-small-2026-12-19',
  'terminal-wide-2026-12-19',
  'terminal-small-2026-12-19',
  'grouped-app-wide-2026-12-20',
  'grouped-app-small-2026-12-20',
  'grouped-terminal-wide-2026-12-20',
  'grouped-terminal-small-2026-12-20',
  'row-pairs-wide-2026-12-20',
  'row-pairs-small-2026-12-20',
  'live-rust-wide-2026-12-20',
  'live-rust-small-2026-12-20',
];

export async function publishedTraces() {
  return Promise.all(archives.map((name) => readReport(join(folder, `${name}.ndjson`))));
}

// Classify before rounding. Use a single character in each scheduled
// position, including any the window observer never matched.
function launch(trial: unknown) {
  const timings: Traces = {};
  visualSeries(trial, timings);
  const samples = timings.fast;
  if (samples?.length !== 1200) throw new Error('Expected 1200 scheduled updates');
  const seen = samples.filter((n) => n !== null);
  const bins = samples
    .map((n) => (n === null ? '-' : n * 120 <= 1000 ? '1' : n * 60 <= 1000 ? '2' : '3'))
    .join('');
  const { stats } = object(object(object(trial).cases).load120);
  return { bins, p50: median(seen), p95: p95(seen), cpu: positive(object(stats).cpuMs, true) / 10 };
}

function report(input: unknown, detailed: boolean, launches = detailed ? 4 : 5) {
  const { trials, mode, names } = object(input);
  requireMatch(names, detailed ? ['base', 'aot'] : partners, 'programs');
  const flags = detailed ? 'resources ' : '';
  requireMatch(mode, `steady load120 ${flags}long-visual`, 'capture mode');
  if (!Array.isArray(trials)) throw new Error('Expected desktop trials');
  const { hz, rounds, results } = ranking(input);
  requireMatch(hz, 120, 'display');
  requireMatch(rounds, launches, 'launch count');
  const costs = detailed ? summarize(input) : undefined;
  return Object.fromEntries(
    results.map((row) => {
      const key = row.program;
      const { gap, medianGap, gap99, complete } = row;
      if (gap === null || medianGap === null || gap99 === null || complete === null)
        throw new Error('Missing observed intervals');
      const version = binary(input, key).version;
      if (typeof version !== 'string') throw new Error('Missing program version');
      const group = trials.filter((t) => object(t).program === key);
      const launches = group.map(launch);
      const host = costs?.[key]?.load120GuiCpuPerSecond;
      if (detailed && host?.runs.length !== rounds) throw new Error('Incomplete host samples');
      return [key, { ...row, gap, medianGap, gap99, complete, version, launches, host }] as const;
    }),
  );
}

function fixedWork(input: unknown) {
  const { trials } = object(input);
  if (!Array.isArray(trials)) throw new Error('Missing trials');
  const cases = object(object(trials[0]).cases);
  return ['warm', 'steady', 'load120', 'rows', 'screen', 'fast'].map(
    (key) => object(object(cases[key]).data).bytes,
  );
}

const shared = ['system', 'kernel', 'arch', 'cpu', 'memoryBytes', 'probe', 'observerSource'];

function study(inputs: unknown[], rows: unknown[] = [], swaps: unknown[] = []) {
  const first = object(inputs[0]);
  const data = inputs.map((input, i) => {
    const detailed = i < 2;
    const current = object(input);
    requireMatch([current.cols, current.rows], i % 2 ? [93, 23] : [172, 43], 'grid');
    for (const key of shared) requireMatch(current[key], first[key], key);
    if (detailed) requireMatch(current.counterSource, first.counterSource, 'counter');
    for (const key of detailed ? ['base', 'aot'] : partners) {
      const reference = key === 'aot' || detailed ? first : inputs[2];
      requireMatch(fingerprint(input, key), fingerprint(reference, key), key);
    }
    // The launcher omits bounds for the compiled driver's default window.
    const bounds = binary(input, 'aot').bounds ?? null;
    requireMatch(binary(input, 'aot').compiled, true, 'compiled driver');
    if (detailed) {
      requireMatch(binary(input, 'base').compiled, true, 'compiled baseline');
      requireMatch(binary(input, 'base').bounds ?? null, bounds, 'Latty bounds');
    } else {
      requireMatch(fixedWork(input), fixedWork(inputs[i % 2]), 'payloads');
      requireMatch(bounds, binary(inputs[i % 2], 'aot').bounds ?? null, 'Latty bounds');
    }
    return report(input, detailed);
  });
  // Each paired comparison changes just one binary and uses independent
  // control launches. Both grids must agree on the host in the swap.
  const swappedHost = swaps.length ? binary(swaps[0], 'aot').host : undefined;
  const paired = (input: unknown, i: number, swap: boolean) => {
    const current = object(input);
    for (const k of [...shared, 'counterSource', 'cols', 'rows'])
      requireMatch(current[k], object(inputs[i])[k], k);
    const updated = binary(inputs[i], 'aot');
    const start = binary(inputs[i], 'base');
    if (swap) {
      if (
        typeof swappedHost !== 'string' ||
        !/^[0-9a-f]{64}$/.test(swappedHost) ||
        swappedHost === start.host
      )
        throw new Error('Expected a different Rust host');
      requireMatch(binary(input, 'aot'), { ...updated, host: swappedHost }, 'updated host');
      requireMatch(binary(input, 'base'), { ...updated, host: start.host }, 'starting host');
    } else {
      requireMatch(binary(input, 'aot'), updated, 'grouped build');
      requireMatch(
        binary(input, 'base'),
        { ...updated, executable: start.executable },
        'single-row build',
      );
    }
    requireMatch(fixedWork(input), fixedWork(inputs[i]), 'payloads');
    return report(input, true, swap ? 8 : 4);
  };
  const driverPairs = rows.map((input, i) => paired(input, i, false));
  const hostPairs = swaps.map((input, i) => paired(input, i, true));
  return {
    driverChanged: binary(first, 'base').executable !== binary(first, 'aot').executable,
    swapHost: typeof swappedHost === 'string' ? swappedHost.slice(0, 12) : undefined,
    host: String(binary(first, 'aot').host).slice(0, 12),
    grids: [
      { app: data[0], field: data[2], rows: driverPairs[0], swap: hostPairs[0] },
      { app: data[1], field: data[3], rows: driverPairs[1], swap: hostPairs[1] },
    ],
  };
}

// A second study can change the driver, renderer and engine together.
// Both use the same starting build and peer executables. Never pool their samples.
export function traceData(inputs: unknown[]) {
  if (![4, 8, 10, 12].includes(inputs.length))
    throw new Error('Expected both grids and both counter modes for each study');
  const first = object(inputs[0]);
  const studies = [study(inputs.slice(0, 4))];
  if (inputs.length >= 8) {
    const next = inputs.slice(4, 8);
    studies.unshift(study(next, inputs.slice(8, 10), inputs.slice(10)));
    for (const key of [...shared, 'counterSource'])
      requireMatch(object(next[0])[key], first[key], key);
    for (const i of [0, 1]) {
      requireMatch(binary(inputs[i], 'base'), binary(next[i], 'base'), 'starting build');
      requireMatch(fixedWork(inputs[i]), fixedWork(next[i]), 'payloads');
      for (const name of partners.slice(1))
        requireMatch(binary(inputs[i + 2], name), binary(next[i + 2], name), name);
    }
    requireMatch(
      studies.map((s) => s.driverChanged),
      [true, false],
      'driver transitions',
    );
  }
  return { cpu: first.cpu, system: first.system, studies };
}

export function updateTraces(html: string, inputs: unknown[]) {
  const tag = '<script type="application/json" id="measurements">';
  const start = html.indexOf(tag);
  const end = html.indexOf('</script>', start);
  if (start < 0 || end < 0) throw new Error('Missing measurement block');
  const data = JSON.stringify(traceData(inputs)).replaceAll('<', '\\u003c');
  return `${html.slice(0, start + tag.length)}\n${data}\n${html.slice(end)}`;
}

if (import.meta.main) {
  const html = await Bun.file(page).text();
  const paths = Bun.argv.slice(2);
  const check = paths[0] === '--check';
  if (check) paths.shift();
  if (paths.length && ![4, 8, 10, 12].includes(paths.length))
    throw new Error(
      'Pass app-wide, app-small, terminal-wide and terminal-small for each study, then optionally the row pair and host pair at each size, grouped by test',
    );
  const inputs = paths.length ? await Promise.all(paths.map(readReport)) : await publishedTraces();
  const result = updateTraces(html, inputs);
  if (check) {
    if (result !== html) throw new Error('Outdated desktop trials');
    console.log(`Every launch and ranking matches the ${inputs.length} archives`);
  } else process.stdout.write(result);
}
