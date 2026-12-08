import { db } from '@/data/store';
import type { AdBrand, ID, MatchAdBrand, NewsletterAdBrand } from '@/types';

export type AdOwnerKind = 'match' | 'newsletter';
export type AdJoin = MatchAdBrand | NewsletterAdBrand;

const ownerIdOf = (kind: AdOwnerKind, j: AdJoin): ID => (kind === 'match' ? (j as MatchAdBrand).matchId : (j as NewsletterAdBrand).newsletterId);

/** Brands linked to a match/newsletter (in `brands` order). */
export function brandsFor(kind: AdOwnerKind, id: ID, joins: readonly AdJoin[], brands: readonly AdBrand[]): AdBrand[] {
  const ids = new Set(joins.filter((j) => ownerIdOf(kind, j) === id).map((j) => j.brandId));
  return brands.filter((b) => ids.has(b.id));
}

/** Make the owner's brands equal `brandIds`: insert missing joins, remove the rest (and duplicates). */
export function setBrands(kind: AdOwnerKind, id: ID, brandIds: readonly ID[]): { added: number; removed: number } {
  const collection = kind === 'match' ? 'matchAdBrands' : 'newsletterAdBrands';
  const current = (db.list(collection) as AdJoin[]).filter((j) => ownerIdOf(kind, j) === id);
  const want = new Set(brandIds);
  const have = new Set(current.map((j) => j.brandId));
  const toAdd = [...want].filter((b) => !have.has(b));
  const toRemove = current.filter((j) => !want.has(j.brandId)).map((j) => j.id);
  const seen = new Set<ID>();
  for (const j of current) {
    if (!want.has(j.brandId)) continue;
    if (seen.has(j.brandId)) toRemove.push(j.id);
    seen.add(j.brandId);
  }
  if (toRemove.length) db.removeMany(collection, toRemove);
  if (toAdd.length) {
    if (kind === 'match') db.insertMany('matchAdBrands', toAdd.map((brandId) => ({ matchId: id, brandId })));
    else db.insertMany('newsletterAdBrands', toAdd.map((brandId) => ({ newsletterId: id, brandId })));
  }
  return { added: toAdd.length, removed: toRemove.length };
}

/** Only https links may be opened. */
export const isSafeTvcUrl = (url: string | null | undefined): url is string => !!url && /^https:\/\//i.test(url.trim());
