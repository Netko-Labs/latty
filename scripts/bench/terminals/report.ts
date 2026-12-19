/** Rebuild the self-contained comparison from a validated desktop run.
 * bun scripts/bench/terminals/report.ts results.json [new-report.html|--check] [other-grid.json] */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readReport } from './archive.ts';
import { headline, summarize } from './metrics.ts';
import { program, ROOT } from './programs.ts';

const template = join(ROOT, 'docs/terminals.html');
const tag = '<script id="samples" type="application/json">';

function compact(n: number) {
  return Number(n.toFixed(4));
}

/** Time samples are pooled. For coverage pool counts as well, so a percentage
 * corresponds to the actual number of observed IDs in the comparison. */
export function data(input: unknown) {
  const results = summarize(input);
  const { cpu, system, start, rows, cols, mode, memoryBytes, rounds, trials } = input as {
    cpu: string;
    system: string;
    start: string;
    rows: number;
    cols: number;
    mode: string;
    memoryBytes: number;
    rounds: number;
    trials: { program: string; version: string; display: { hz: number }; frames: number }[];
  };
  if (!mode.includes('parser') || !mode.includes('visual') || !trials[0])
    throw new Error('The interactive report needs a combined --visual run');
  const series = Object.entries(results).map(([name, fields]) => {
    const first = trials.find((t) => t.program === name);
    if (!first) throw new Error('Missing first run');
    const metrics = Object.fromEntries(
      Object.entries(fields).map(([key, value]) => {
        const { n, value: median } = headline(key, value, first.frames);
        return [key, [compact(median), compact(value.p95), n, value.runs.map(compact)]];
      }),
    );
    return { name: program(name), version: first.version, metrics };
  });
  return {
    cpu,
    system,
    date: start.slice(0, 10),
    rows,
    cols,
    rounds,
    memory: memoryBytes / 2 ** 30,
    hz: trials[0].display.hz,
    frames: trials[0].frames,
    series,
  };
}

export function update(html: string, report: unknown, extra?: unknown) {
  const begin = html.indexOf(tag);
  const end = html.indexOf('</script>', begin);
  if (begin < 0 || end < 0) throw new Error('Missing data block');
  const runs = [data(report)];
  if (extra !== undefined) {
    const first = runs[0];
    const other = data(extra);
    if (!first || (first.rows === other.rows && first.cols === other.cols))
      throw new Error('Expected a different grid size');
    runs.push(other);
  }
  const samples = runs.map((v) => JSON.stringify(v).replaceAll('<', '\\u003c')).join(',\n');
  return `${html.slice(0, begin + tag.length)}\n[\n${samples}\n]\n${html.slice(end)}`;
}

if (import.meta.main) {
  const [, , file, out, second] = Bun.argv;
  if (!file) throw new Error('Pass a completed combined report');
  const page = readFileSync(template, 'utf8');
  const result = update(
    page,
    await readReport(file),
    second ? await readReport(second) : undefined,
  );
  if (out === '--check') {
    if (page !== result) throw new Error('Report is out of date');
    console.log('Report matches all raw trials');
  } else if (out) {
    if (!out.endsWith('.html')) throw new Error('Expected a new HTML path');
    writeFileSync(out, result, { flag: 'wx' });
  } else {
    process.stdout.write(result);
  }
}
