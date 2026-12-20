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

export async function publishedTraces() {
  return Promise.all(
    ['app-wide', 'app-small', 'terminal-wide', 'terminal-small'].map((name) =>
      readReport(join(folder, `${name}-2026-12-19.ndjson`)),
    ),
  );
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

function report(input: unknown, detailed: boolean) {
  const { trials, mode, names } = object(input);
  requireMatch(names, detailed ? ['base', 'aot'] : partners, 'programs');
  const flags = detailed ? 'resources ' : '';
  requireMatch(mode, `steady load120 ${flags}long-visual`, 'capture mode');
  if (!Array.isArray(trials)) throw new Error('Expected desktop trials');
  const { hz, rounds, results } = ranking(input);
  requireMatch(hz, 120, 'display');
  requireMatch(rounds, detailed ? 4 : 5, 'launch count');
  const costs = detailed ? summarize(input) : undefined;
  return Object.fromEntries(
    results.map((row) => {
      const key = row.program;
      if (row.gap === null || row.medianGap === null) throw new Error('Missing observed intervals');
      const version = binary(input, key).version;
      if (typeof version !== 'string') throw new Error('Missing program version');
      const group = trials.filter((t) => object(t).program === key);
      const launches = group.map(launch);
      const host = costs?.[key]?.load120GuiCpuPerSecond;
      if (detailed && host?.runs.length !== rounds) throw new Error('Incomplete host samples');
      return [key, { ...row, version, launches, host }] as const;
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

export function traceData(inputs: unknown[]) {
  if (inputs.length !== 4) throw new Error('Expected both grids and both counter modes');
  const first = object(inputs[0]);
  const data = inputs.map((input, i) => {
    const detailed = i < 2;
    const current = object(input);
    requireMatch([current.cols, current.rows], i % 2 ? [93, 23] : [172, 43], 'grid');
    for (const key of ['system', 'kernel', 'arch', 'cpu', 'memoryBytes', 'probe', 'observerSource'])
      requireMatch(current[key], first[key], key);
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
      requireMatch(binary(input, 'base').executable, binary(input, 'aot').executable, 'driver');
    } else {
      requireMatch(fixedWork(input), fixedWork(inputs[i % 2]), 'payloads');
      requireMatch(bounds, binary(inputs[i % 2], 'aot').bounds ?? null, 'Latty bounds');
    }
    return report(input, detailed);
  });
  return {
    cpu: first.cpu,
    system: first.system,
    grids: [
      { app: data[0], field: data[2] },
      { app: data[1], field: data[3] },
    ],
  };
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
  if (paths.length && paths.length !== 4)
    throw new Error('Pass app-wide, app-small, terminal-wide and terminal-small in that order');
  const inputs = paths.length ? await Promise.all(paths.map(readReport)) : await publishedTraces();
  const result = updateTraces(html, inputs);
  if (check) {
    if (result !== html) throw new Error('Outdated desktop trials');
    console.log('Every launch and ranking matches the four archives');
  } else process.stdout.write(result);
}
