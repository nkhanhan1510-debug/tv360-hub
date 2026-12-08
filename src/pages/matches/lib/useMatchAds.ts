import { useMemo } from 'react';
import { useCollection } from '@/data';
import type { AdBrand, ID } from '@/types';

/** Ad brands + per-match brand index (one pass over the join table). */
export function useMatchAds() {
  const brands = useCollection('adBrands');
  const joins = useCollection('matchAdBrands');
  const sorted = useMemo(() => [...brands].sort((a, b) => a.sortOrder - b.sortOrder), [brands]);
  const byMatch = useMemo(() => {
    const brandById = new Map(sorted.map((b, i) => [b.id, { b, i }]));
    const picked = new Map<ID, { b: AdBrand; i: number }[]>();
    for (const j of joins) {
      const hit = brandById.get(j.brandId);
      if (!hit) continue;
      const list = picked.get(j.matchId);
      if (list) {
        if (!list.includes(hit)) list.push(hit);
      }
      else picked.set(j.matchId, [hit]);
    }
    const out = new Map<ID, AdBrand[]>();
    for (const [matchId, list] of picked) out.set(matchId, list.sort((x, y) => x.i - y.i).map((x) => x.b));
    return out;
  }, [joins, sorted]);
  const idsByMatch = useMemo(() => new Map([...byMatch].map(([k, v]) => [k, v.map((b) => b.id)])), [byMatch]);
  return { brands: sorted, byMatch, idsByMatch };
}
