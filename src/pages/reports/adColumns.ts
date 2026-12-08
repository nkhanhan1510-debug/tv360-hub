import { brandsFor, type AdJoin, type AdOwnerKind } from '@/features/ads';
import type { AdBrand, ID } from '@/types';

/** Export cell: brand names of an owner joined by ", " (empty string when none). */
export function adNames(kind: AdOwnerKind, id: ID, joins: readonly AdJoin[], brands: readonly AdBrand[]): string {
  return brandsFor(kind, id, joins, brands)
    .map((b) => b.name)
    .join(', ');
}

/** Export cell for match exclusivity. */
export const exclusiveLabel = (isExclusive?: boolean): string => (isExclusive ? 'Có' : '');
