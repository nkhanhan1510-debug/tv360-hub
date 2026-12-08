import { describe, expect, it } from 'vitest';
import type { ContentLink, ProductCategory, SlotCategoryMap } from '@/types';
import { filterByMonth, formatMSS, missingInfo, ownerOf, parseMSS, productsFromLinks, resolveCategory } from './index';

const cat = (id: string, name: string, isVideo: boolean): ProductCategory => ({ id, name, isVideo, sortOrder: 0, isActive: true, createdAt: '', updatedAt: '' });
const map = (id: string, ownerType: SlotCategoryMap['ownerType'], slotPrefix: string, categoryId: string): SlotCategoryMap => ({
  id,
  ownerType,
  slotPrefix,
  categoryId,
  createdAt: '',
  updatedAt: '',
});
const link = (p: Partial<ContentLink>): ContentLink => ({
  id: 'l',
  ownerType: 'match',
  ownerId: 'm1',
  slot: 'hl_youtube',
  url: 'https://y',
  platform: 'youtube',
  createdAt: '',
  updatedAt: '',
  ...p,
});
const cats = [cat('p', 'Poster', false), cat('h', 'Highlight', true), cat('c', 'Clip', true), cat('n', 'Bản tin', true)];
const maps = [
  map('1', 'match', 'poster_result', 'p'),
  map('2', 'match', 'hl_', 'h'),
  map('3', 'match', 'km_', 'c'),
  map('4', 'match', 'hl_vertical', 'c'),
  map('5', 'newsletter', '', 'n'),
];

describe('resolveCategory', () => {
  it('uses the longest prefix', () => {
    expect(resolveCategory(link({ slot: 'hl_vertical_tiktok' }), maps, cats)!.id).toBe('c');
    expect(resolveCategory(link({ slot: 'hl_youtube' }), maps, cats)!.id).toBe('h');
  });
  it('categoryId overrides, empty prefix matches all, none -> null', () => {
    expect(resolveCategory(link({ categoryId: 'p' }), maps, cats)!.id).toBe('p');
    expect(resolveCategory(link({ ownerType: 'newsletter', slot: 'x' }), maps, cats)!.id).toBe('n');
    expect(resolveCategory(link({ ownerType: 'poster', slot: '' }), maps, cats)).toBeNull();
  });
});

describe('duration', () => {
  it('formats and parses', () => {
    expect(formatMSS(125)).toBe('2:05');
    expect(formatMSS(3725)).toBe('1:02:05');
    expect(formatMSS(null)).toBe('');
    expect(parseMSS('2:05')).toBe(125);
    expect(parseMSS('02:05')).toBe(125);
    expect(parseMSS('1:02:05')).toBe(3725);
    expect(parseMSS('2:75')).toBeNull();
    expect(parseMSS('abc')).toBeNull();
    expect(parseMSS('125')).toBeNull();
  });
});

describe('products', () => {
  it('ownerOf prefers ownerStaffId', () => {
    expect(ownerOf({ ownerStaffId: 'a', createdBy: 'b' })).toBe('a');
    expect(ownerOf({ ownerStaffId: null, createdBy: 'b' })).toBe('b');
    expect(ownerOf({})).toBeNull();
  });
  it('missingInfo: duration only for video', () => {
    expect(missingInfo({}, cats[1])).toEqual(['duration', 'date', 'image']);
    expect(missingInfo({}, cats[0])).toEqual(['date', 'image']);
    expect(missingInfo({ durationSec: 5, publishedAt: '2026-12-01', thumbnailUrl: 'x' }, cats[1])).toEqual([]);
  });
  it('productsFromLinks builds rows and the month filter works', () => {
    const rows = productsFromLinks(
      [
        link({ id: 'a', publishedAt: '2026-12-02', createdBy: 's1', title: 'T' }),
        link({ id: 'b', url: '' }),
        link({ id: 'c', slot: 'km_tiktok', seq: 2, publishedAt: '2026-11-30' }),
      ],
      { maps, categories: cats, matches: [{ id: 'm1', title: 'A vs B' } as never], staff: [{ id: 's1', displayName: 'Tú' } as never] },
    );
    expect(rows.map((r) => r.linkId)).toEqual(['a', 'c']);
    expect(rows[0]).toMatchObject({ title: 'T', categoryName: 'Highlight', staffName: 'Tú', sourceLabel: 'A vs B', missing: ['duration', 'image'] });
    expect(rows[1]).toMatchObject({ seq: 2, title: 'A vs B', categoryName: 'Clip' });
    expect(filterByMonth(rows, '2026-12').map((r) => r.linkId)).toEqual(['a']);
    expect(filterByMonth(rows, { year: 2026, month: 11 }).map((r) => r.linkId)).toEqual(['c']);
  });
});
