import type { ContentLinkOwnerType } from '@/types';
import { db } from './store';

export const DEFAULT_AD_BRANDS = ['Hoàng Hà Mobile', 'Pencco', 'US Kolor', 'Kobler'] as const;

export const DEFAULT_PRODUCT_CATEGORIES: ReadonlyArray<{ name: string; isVideo: boolean }> = [
  { name: 'Thiết kế Poster thể thao', isVideo: false },
  { name: 'Highlight/Best Cut', isVideo: true },
  { name: 'Clip ngắn', isVideo: true },
  { name: 'Bản tin', isVideo: true },
];

export const DEFAULT_SLOT_CATEGORY_MAP: ReadonlyArray<{ ownerType: ContentLinkOwnerType; slotPrefix: string; category: string }> = [
  { ownerType: 'match', slotPrefix: 'poster_result', category: 'Thiết kế Poster thể thao' },
  { ownerType: 'match', slotPrefix: 'hl_', category: 'Highlight/Best Cut' },
  { ownerType: 'match', slotPrefix: 'km_', category: 'Clip ngắn' },
  { ownerType: 'poster', slotPrefix: '', category: 'Thiết kế Poster thể thao' },
  { ownerType: 'clip', slotPrefix: '', category: 'Clip ngắn' },
  { ownerType: 'newsletter', slotPrefix: '', category: 'Bản tin' },
];

/**
 * Local mode (idempotent): add any missing default ad brands, product categories and slot->category map rows.
 * Matches by name / (ownerType, slotPrefix); never updates or deletes. Returns the number of rows inserted.
 */
export function ensureProductCatalog(): number {
  let added = 0;
  const brands = db.list('adBrands');
  const newBrands = DEFAULT_AD_BRANDS.filter((n) => !brands.some((b) => b.name === n));
  newBrands.forEach((name, i) => {
    db.insert('adBrands', { name, tvcUrl: null, note: null, isActive: true, sortOrder: brands.length + i }, { log: false });
    added++;
  });

  const cats = db.list('productCategories');
  for (const [i, c] of DEFAULT_PRODUCT_CATEGORIES.entries()) {
    if (cats.some((x) => x.name === c.name)) continue;
    db.insert('productCategories', { name: c.name, isVideo: c.isVideo, sortOrder: cats.length + i, isActive: true }, { log: false });
    added++;
  }

  const catByName = new Map(db.list('productCategories').map((c) => [c.name, c.id]));
  const maps = db.list('slotCategoryMap');
  for (const m of DEFAULT_SLOT_CATEGORY_MAP) {
    const categoryId = catByName.get(m.category);
    if (!categoryId || maps.some((x) => x.ownerType === m.ownerType && x.slotPrefix === m.slotPrefix)) continue;
    db.insert('slotCategoryMap', { ownerType: m.ownerType, slotPrefix: m.slotPrefix, categoryId }, { log: false });
    added++;
  }
  return added;
}
