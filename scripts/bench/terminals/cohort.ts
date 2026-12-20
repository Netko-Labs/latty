/** Shared checks for comparing completed desktop runs. Logical window
 * dimensions can differ across grids. The executable inputs must agree. */
import { object } from './validate.ts';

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
