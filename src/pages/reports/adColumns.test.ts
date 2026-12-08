import { describe, expect, it } from 'vitest';
import type { AdBrand, MatchAdBrand } from '@/types';
import { adNames, exclusiveLabel } from './adColumns';

const brands = [
  { id: 'b1', name: 'Pencco', isActive: true, sortOrder: 0 },
  { id: 'b2', name: 'Kobler', isActive: true, sortOrder: 1 },
] as AdBrand[];
const joins = [
  { id: 'j1', matchId: 'm1', brandId: 'b2' },
  { id: 'j2', matchId: 'm1', brandId: 'b1' },
  { id: 'j3', matchId: 'm2', brandId: 'b1' },
] as MatchAdBrand[];

describe('report ad columns', () => {
  it('joins brand names of an owner', () => {
    expect(adNames('match', 'm1', joins, brands)).toBe('Pencco, Kobler');
    expect(adNames('match', 'm9', joins, brands)).toBe('');
  });
  it('labels exclusivity', () => {
    expect(exclusiveLabel(true)).toBe('Có');
    expect(exclusiveLabel(undefined)).toBe('');
  });
});
