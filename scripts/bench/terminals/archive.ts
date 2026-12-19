/** One report header followed by one line per completed terminal run.
 * Keep all measurements, including skipped updates and launch outliers. */
function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected a report object');
  return value as Record<string, unknown>;
}

export function archive(report: unknown): string {
  const { trials, ...header } = fields(report);
  if (!Array.isArray(trials) || !trials.length) throw new Error('No trials');
  return `${[header, ...trials].map((v) => JSON.stringify(fields(v))).join('\n')}\n`;
}

export function parseArchive(text: string) {
  const [header, ...trials] = text
    .trimEnd()
    .split('\n')
    .map((s) => fields(JSON.parse(s)));
  if (!header || 'trials' in header || !trials.length) throw new Error('Invalid report header');
  return { ...header, trials };
}

export async function readReport(path: string): Promise<unknown> {
  const file = Bun.file(path);
  return path.endsWith('.ndjson') ? parseArchive(await file.text()) : file.json();
}

if (import.meta.main) {
  const file = Bun.argv[2];
  if (!file) throw new Error('Pass a raw report to archive');
  process.stdout.write(archive(await readReport(file)));
}
