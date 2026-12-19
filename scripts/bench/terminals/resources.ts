/** Rebuild the interactive measurements and the separate recovery comparison. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRecovery } from '../recovery.ts';
import { readReport } from './archive.ts';
import { ROOT } from './programs.ts';
import { recoveryChart } from './recovery-chart.ts';
import { study } from './study.ts';
import { object } from './validate.ts';

const folder = join(ROOT, 'docs/benchmarks');
const page = join(folder, 'resources.html');
const tag = '<script id="evidence" type="application/json">';
const sources = ['cost-wide', 'cost-small', 'field-wide', 'field-small'] as const;

export function published() {
  return Promise.all(sources.map((name) => readReport(join(folder, `${name}-2026-12-19.ndjson`))));
}

function requireMatch(a: unknown, b: unknown, label: string) {
  if (a === undefined || !Bun.deepEquals(a, b)) throw new Error(`Inconsistent ${label}`);
}

function binary(report: unknown, name: string) {
  return object(object(object(report).builds)[name]);
}

function fingerprint(report: unknown, name: string) {
  const { bounds: _windowSize, ...value } = binary(report, name);
  return value;
}

// Compare the fixed input phases. The busy key phase continues until all
// replies arrive. summarize already checks payload sizes between launches.
function payloads(source: unknown) {
  const { trials } = object(source);
  if (!Array.isArray(trials)) throw new Error('Missing trials');
  const cases = object(object(trials[0]).cases);
  return ['plain', 'logs', 'tui', 'warm', 'steady', 'load120', 'rows', 'screen', 'fast'].map(
    (key) => object(object(cases[key]).data).bytes,
  );
}

// Keep comparisons on one machine, with the same probe, binaries, source
// dependencies and observer. Logical dimensions change between grids.
export function evidence(inputs: unknown[]) {
  const reports = inputs.map(study);
  if (reports.length !== 4) throw new Error('Expected two grids and two samplers');
  const baseline = object(inputs[0]);
  for (const [i, input] of inputs.entries()) {
    const report = reports[i];
    if (!report) throw new Error('Missing report');
    const row = object(input);
    requireMatch(report.detailed, i < 2, 'counter mode');
    requireMatch([report.cols, report.rows], i % 2 ? [93, 23] : [172, 43], 'grid');
    for (const key of ['system', 'kernel', 'arch', 'cpu', 'memoryBytes', 'probe', 'observerSource'])
      requireMatch(row[key], baseline[key], key);
    if (report.detailed) requireMatch(row.counterSource, baseline.counterSource, 'counter');
    for (const name of ['base', 'aot'])
      requireMatch(fingerprint(input, name), fingerprint(baseline, name), name);
    for (const { id, version } of report.series) {
      const first = inputs[report.detailed ? 0 : 2];
      const build = binary(input, id);
      requireMatch(version, build.version, `${id} version`);
      requireMatch(fingerprint(input, id), fingerprint(first, id), id);
      if (id === 'base' || id === 'aot' || id === 'prior' || id === 'latty') {
        const dimensions = binary(inputs[i % 2], 'base').bounds;
        requireMatch(build.bounds ?? null, dimensions ?? null, 'Latty window');
      }
    }
    requireMatch(payloads(row), payloads(inputs[i % 2]), 'payloads');
  }
  const prior = fingerprint(baseline, 'prior');
  const base = fingerprint(baseline, 'base');
  const current = fingerprint(baseline, 'latty');
  const compiled = fingerprint(baseline, 'aot');
  // The report labels the two runtime generations explicitly.
  requireMatch(prior.version, 'Latty (Bun 1.4.0)', 'original version');
  requireMatch(base.version, 'Latty (Bun 1.5.0)', 'Bun upgrade');
  requireMatch(current.version, base.version, 'updated version');
  for (const field of ['entry', 'engine', 'host', 'driver'])
    requireMatch(prior[field], base[field], `Bun comparison ${field}`);
  requireMatch(base.executable, current.executable, 'runtime');
  requireMatch(compiled.compiled, true, 'compiled build');
  for (const field of ['engine', 'host'])
    requireMatch(current[field], compiled[field], `compiled ${field}`);
  return reports;
}

export function updateResources(html: string, inputs: unknown[], includeRecovery: boolean) {
  let supplement = '';
  if (includeRecovery) {
    const { original, compiled } = parseRecovery(
      readFileSync(join(folder, 'recovery-2026-12-19.ndjson'), 'utf8'),
    );
    supplement = recoveryChart(original, compiled);
  }
  const panel = /<!--recovery-->[\s\S]*?<!--\/recovery-->/;
  if (!panel.test(html)) throw new Error('Missing recovery panel');
  html = html.replace(panel, `<!--recovery-->${supplement}<!--/recovery-->`);
  const start = html.indexOf(tag);
  const end = html.indexOf('</script>', start);
  if (start < 0 || end < 0) throw new Error('Missing evidence block');
  const data = evidence(inputs).map((item) => JSON.stringify(item).replaceAll('<', '\\u003c'));
  return `${html.slice(0, start + tag.length)}\n[\n${data.join(',\n')}\n]\n${html.slice(end)}`;
}

if (import.meta.main) {
  const [, , action, ...paths] = Bun.argv;
  const input = paths.length ? await Promise.all(paths.map(readReport)) : await published();
  const html = readFileSync(page, 'utf8');
  const result = updateResources(html, input, paths.length === 0);
  if (action === '--check') {
    if (html !== result) throw new Error('Outdated resource report');
    console.log('Resource charts and marker traces match the requested archives');
  } else if (action?.endsWith('.html')) {
    writeFileSync(action, result, { flag: 'wx' });
  } else if (action) throw new Error('Expected --check or a new HTML path');
  else process.stdout.write(result);
}
