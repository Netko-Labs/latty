type Dict = Record<string, unknown>;
export const object = (value: unknown): Dict => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Expected an object');
  return value as Dict;
};

export function positive(value: unknown, zero = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (!zero && value === 0))
    throw new Error('Missing or invalid measurement');
  return value;
}

export function numbers(value: unknown, count: number, zero = false): number[] {
  if (!Array.isArray(value) || value.length !== count) throw new Error('Missing or extra samples');
  return value.map((v) => positive(v, zero));
}
