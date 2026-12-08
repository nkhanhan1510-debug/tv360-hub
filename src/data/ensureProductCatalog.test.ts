// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { db, loadAll } from './store';
import { clearLocalStorage } from './localAdapter';
import { ensureProductCatalog } from './ensureProductCatalog';

describe('ensureProductCatalog', () => {
  beforeEach(async () => {
    clearLocalStorage();
    await loadAll();
  });

  it('seeds 4 brands, 4 categories and 6 map rows', () => {
    expect(ensureProductCatalog()).toBe(14);
    expect(db.list('adBrands').map((b) => b.name)).toEqual(['Hoàng Hà Mobile', 'Pencco', 'US Kolor', 'Kobler']);
    expect(db.list('productCategories')).toHaveLength(4);
    expect(db.list('slotCategoryMap')).toHaveLength(6);
    const clip = db.list('productCategories').find((c) => c.name === 'Clip ngắn')!;
    expect(db.list('slotCategoryMap').find((m) => m.ownerType === 'match' && m.slotPrefix === 'km_')!.categoryId).toBe(clip.id);
  });

  it('is idempotent and never overwrites edits', () => {
    ensureProductCatalog();
    const b = db.list('adBrands')[0];
    db.update('adBrands', b.id, { tvcUrl: 'https://x.test/v' }, { log: false });
    expect(ensureProductCatalog()).toBe(0);
    expect(db.get('adBrands', b.id)!.tvcUrl).toBe('https://x.test/v');
    expect(db.list('slotCategoryMap')).toHaveLength(6);
  });
});
