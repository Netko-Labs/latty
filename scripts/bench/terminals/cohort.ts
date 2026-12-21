/** Shared checks for comparing completed desktop runs. Logical window
 * dimensions can differ across grids. The executable inputs must agree. */
import { object, positive } from './validate.ts';

export function requireMatch(a: unknown, b: unknown, label: string) {
  if (a === undefined || !Bun.deepEquals(a, b)) throw new Error(`Inconsistent ${label}`);
}

export function binary(report: unknown, name: string) {
  return object(object(object(report).builds)[name]);
}

export function fingerprint(report: unknown, name: string) {
  const { bounds: _windowSize, ...value } = binary(report, name);
  return value;
}

export const shared = ['system', 'kernel', 'arch', 'cpu', 'memoryBytes', 'probe', 'observerSource'];

export function fixedWork(input: unknown) {
  const { trials } = object(input);
  if (!Array.isArray(trials)) throw new Error('Missing trials');
  const cases = object(object(trials[0]).cases);
  return ['warm', 'steady', 'load120', 'rows', 'screen', 'fast'].map((key) =>
    positive(object(object(cases[key]).data).bytes),
  );
}

export function replaceMeasurements(html: string, values: () => unknown) {
  const tag = '<script type="application/json" id="measurements">';
  const start = html.indexOf(tag);
  const end = html.indexOf('</script>', start);
  if (start < 0 || end < 0) throw new Error('Missing measurement block');
  const data = JSON.stringify(values()).replaceAll('<', '\\u003c');
  return `${html.slice(0, start + tag.length)}\n${data}\n${html.slice(end)}`;
}
