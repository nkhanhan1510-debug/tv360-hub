import { useCollection } from '@/data';
import { AdBadges, AdBrandSelect, brandsFor, setBrands } from '@/features/ads';

/** Ad badges of a newsletter; managers get a compact dropdown to add/remove brands. */
export function NewsletterAds({ newsletterId, canEdit }: { newsletterId: string; canEdit: boolean }) {
  const brands = useCollection('adBrands');
  const joins = useCollection('newsletterAdBrands');
  const mine = brandsFor('newsletter', newsletterId, joins, brands);
  if (!mine.length && !canEdit) return null;
  return (
    <div data-testid="newsletter-ads" className="flex flex-wrap items-center gap-2">
      {canEdit && (
        <AdBrandSelect
          brands={brands}
          value={mine.map((b) => b.id)}
          onChange={(ids) => setBrands('newsletter', newsletterId, ids)}
          placeholder="+ Quảng cáo"
          manageHref="/admin/catalog?tab=adBrands"
          className="w-auto"
        />
      )}
      <AdBadges brands={mine} />
    </div>
  );
}
