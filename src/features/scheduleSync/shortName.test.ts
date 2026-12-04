import { describe, expect, it } from 'vitest';
import { makeShortName } from './shortName';

const NAMES = [
  'UEFA Champions League 2026/27',
  'UEFA Europa League 2026/27',
  'UEFA Conference League 2026/27',
  'FIFA U17 World Cup 2026',
  'Bundesliga 2026/27',
  'AFC Champions League Elite 2026/27',
  'AFC Champions League Two 2026/27',
  'Formula 1',
  'UEFA Nations League 2026/27',
];

describe('makeShortName', () => {
  it('basic cases', () => {
    expect(makeShortName('UEFA Champions League 2026/27')).toBe('UCL');
    expect(makeShortName('AFC Champions League Elite 2026/27')).toBe('ACLE');
    expect(makeShortName('Bundesliga 2026/27')).toBe('Bundesliga');
    expect(makeShortName('Formula 1')).toBe('F1');
    expect(makeShortName('Foo Bar (Women) 2026')).toBe('FB');
  });
  it('dedupes against existing within 12 chars', () => {
    expect(makeShortName('UEFA Conference League', ['UCL'])).toBe('UCL2');
    expect(makeShortName('Bundesliga', ['Bundesliga'])).toBe('Bundesliga2'.slice(0, 12));
    expect(makeShortName('Abcdefghijklmnop', ['Abcdefghijkl']).length).toBeLessThanOrEqual(12);
  });
  it('the 9 real names are <=12 and unique', () => {
    const out: string[] = [];
    for (const n of NAMES) out.push(makeShortName(n, out));
    out.forEach((s) => expect(s.length).toBeLessThanOrEqual(12));
    expect(new Set(out.map((s) => s.toLowerCase())).size).toBe(NAMES.length);
  });
});
