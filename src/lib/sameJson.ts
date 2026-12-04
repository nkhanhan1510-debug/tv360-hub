/** Canonical JSON: sorted keys, undefined/missing = null. */
function stable(v: unknown): string {
  if (v === undefined || v === null) return 'null';
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Key-order-independent deep equality (undefined === null === missing). */
export const sameJson = (a: unknown, b: unknown): boolean => stable(a) === stable(b);
