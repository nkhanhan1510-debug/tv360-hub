import type { ContentLink, ID, ProductCategory, SlotCategoryMap } from '@/types';

/** categoryId override -> longest matching slot_prefix for the owner type -> null (uncategorised). */
export function resolveCategory(
  link: Pick<ContentLink, 'ownerType' | 'slot' | 'categoryId'>,
  maps: readonly SlotCategoryMap[],
  categories: readonly ProductCategory[],
): ProductCategory | null {
  const byId = new Map<ID, ProductCategory>(categories.map((c) => [c.id, c]));
  if (link.categoryId) {
    const c = byId.get(link.categoryId);
    if (c) return c;
  }
  let best: SlotCategoryMap | null = null;
  for (const m of maps) {
    if (m.ownerType !== link.ownerType || !link.slot.startsWith(m.slotPrefix) || !byId.has(m.categoryId)) continue;
    if (!best || m.slotPrefix.length > best.slotPrefix.length) best = m;
  }
  return best ? byId.get(best.categoryId)! : null;
}

/** Effective maker of a product: owner_staff_id, else created_by. */
export const ownerOf = (link: Pick<ContentLink, 'ownerStaffId' | 'createdBy'>): ID | null => link.ownerStaffId ?? link.createdBy ?? null;
