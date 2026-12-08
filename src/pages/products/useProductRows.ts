import { useMemo } from 'react';
import { useCollection } from '@/data';
import { productsFromLinks, type ProductRow } from '@/features/products';

export function useProductRows(): { rows: ProductRow[]; newsletters: ReturnType<typeof useCollection<'newsletters'>>; clips: ReturnType<typeof useCollection<'newsletterClips'>> } {
  const links = useCollection('contentLinks');
  const categories = useCollection('productCategories');
  const maps = useCollection('slotCategoryMap');
  const matches = useCollection('matches');
  const newsletters = useCollection('newsletters');
  const newsletterTypes = useCollection('newsletterTypes');
  const posters = useCollection('posters');
  const clips = useCollection('newsletterClips');
  const staff = useCollection('staff');
  const rows = useMemo(
    () => productsFromLinks(links, { maps, categories, matches, newsletters, newsletterTypes, posters, clips, staff }),
    [links, maps, categories, matches, newsletters, newsletterTypes, posters, clips, staff],
  );
  return { rows, newsletters, clips };
}
