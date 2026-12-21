/** Audit first sightings in discarded runs without changing the scored report.
 * Compare at most one attempt per terminal and round. Silently retaining a
 * replay in the normal benchmark would hide a visibly reversed update. */
import { readReport } from './archive.ts';
import { binary, requireMatch, shared } from './cohort.ts';
import { ranking } from './rank.ts';
import { numbers, object, positive } from './validate.ts';

export function firstSightings(events: unknown) {
  if (!Array.isArray(events)) throw new Error('Missing window observations');
  const ids = new Set<number>();
  let highest = -1;
  let last = 0;
  return events.filter((sample) => {
    const [id = -1, tick = 0, arrival = 0] = numbers(sample, 3, true);
    if (!Number.isSafeInteger(id) || tick <= last || tick > arrival)
      throw new Error('Invalid ID or observer clock');
    last = tick;
    if (ids.has(id)) return false;
    if (id <= highest) throw new Error('New marker arrived out of order');
    highest = id;
    ids.add(id);
    return true;
  });
}

export function sensitivity(input: unknown, discarded: unknown[]) {
  const scored = ranking(input).results;
  const report = object(input);
  if (!Array.isArray(report.trials)) throw new Error('Missing trials');
  const trials = report.trials.slice();
  const rows = discarded.map(object).filter((r) => r.start === report.start);
  rows.sort((a, b) => positive(a.savedAtMs) - positive(b.savedAtMs));
  const covered = new Set<number>();
  let used = 0;
  for (const row of rows) {
    for (const field of [...shared, 'cols', 'rows', 'mode'])
      requireMatch(row[field], report[field], field);
    const at = positive(row.savedAtMs);
    if (!(Date.parse(String(report.start)) <= at && at <= Date.parse(String(report.finish))))
      throw new Error('Attempt outside benchmark window');
    const trial = object(row.trial);
    const { program, round } = trial;
    requireMatch(row.binary, binary(report, String(program)), 'terminal build');
    const index = trials.findIndex(
      (t) => object(t).program === program && object(t).round === round,
    );
    if (index < 0) throw new Error('No matching terminal and round');
    if (covered.has(index)) continue;
    covered.add(index);
    const display = object(trial.display);
    if (
      display.inactiveFrames !== 0 ||
      !String(row.error).startsWith('Error: Invalid observer ordering')
    )
      continue;
    const events = firstSightings(display.events);
    if (!Array.isArray(display.events) || events.length === display.events.length)
      throw new Error('Expected a repeated marker');
    trials[index] = { ...trial, display: { ...display, events } };
    used++;
  }
  // Revalidate order, clock, coverage, dimensions and all other normal checks.
  const first = ranking({ ...report, trials }).results;
  return { discarded: rows.length, affected: covered.size, used, scored, first };
}

if (import.meta.main) {
  const [, , report, attempts] = Bun.argv;
  if (!report || !attempts) throw new Error('Pass a scored report and unscored NDJSON');
  const raw = (await Bun.file(attempts).text()).trim();
  const rows = raw ? raw.split('\n').map((line) => JSON.parse(line)) : [];
  const result = sensitivity(await readReport(report), rows);
  console.log(JSON.stringify(result, null, 2));
}
