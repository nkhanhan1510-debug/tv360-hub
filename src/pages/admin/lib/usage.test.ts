import { describe, expect, it } from 'vitest';
import type { CollectionName } from '@/types';
import { catalogUsage, isHttpsUrl } from './usage';

const lister = (data: Partial<Record<CollectionName, unknown[]>>) =>
  ((c: CollectionName) => (data[c] ?? [])) as Parameters<typeof catalogUsage>[2];

describe('catalogUsage ads/products', () => {
  it('counts brand use in matches and newsletters', () => {
    const list = lister({ matchAdBrands: [{ brandId: 'b' }, { brandId: 'x' }], newsletterAdBrands: [{ brandId: 'b' }] });
    expect(catalogUsage('adBrands', 'b', list).parts).toEqual(['1 trận', '1 bản tin']);
  });
  it('counts category use in links and slot map', () => {
    const list = lister({ contentLinks: [{ categoryId: 'c' }], slotCategoryMap: [{ categoryId: 'c' }, { categoryId: 'd' }] });
    expect(catalogUsage('productCategories', 'c', list).total).toBe(2);
    expect(catalogUsage('productCategories', 'z', list).total).toBe(0);
  });
});

describe('catalogUsage poster/newsletter types', () => {
  it('counts posters using a poster type', () => {
    const list = lister({ posters: [{ typeId: 'a' }, { typeId: 'a' }, { typeId: 'b' }] });
    const u = catalogUsage('posterTypes', 'a', list);
    expect(u.total).toBe(2);
    expect(u.parts).toEqual(['2 poster']);
  });

  it('returns zero for unused poster type', () => {
    expect(catalogUsage('posterTypes', 'z', lister({ posters: [{ typeId: 'a' }] })).total).toBe(0);
  });

  it('counts newsletters using a newsletter type', () => {
    const list = lister({ newsletters: [{ typeId: 'n1' }, { typeId: undefined }] });
    const u = catalogUsage('newsletterTypes', 'n1', list);
    expect(u.total).toBe(1);
    expect(u.parts).toEqual(['1 bản tin']);
  });

  it('does not mix poster and newsletter usage', () => {
    const list = lister({ posters: [{ typeId: 'x' }], newsletters: [] });
    expect(catalogUsage('newsletterTypes', 'x', list).total).toBe(0);
  });
});

describe('isHttpsUrl', () => {
  it('accepts only https', () => {
    expect(isHttpsUrl('https://drive.google.com/x')).toBe(true);
    expect(isHttpsUrl('http://drive.google.com/x')).toBe(false);
    expect(isHttpsUrl('javascript:alert(1)')).toBe(false);
  });
});
