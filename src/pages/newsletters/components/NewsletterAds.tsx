import { useState } from 'react';
import { useCollection } from '@/data';
import { AdBadges, AdBrandPicker, brandsFor, setBrands } from '@/features/ads';

/** Ad badges of a newsletter; managers get a small popover to add/remove brands. */
export function NewsletterAds({ newsletterId, canEdit }: { newsletterId: string; canEdit: boolean }) {
  const brands = useCollection('adBrands');
  const joins = useCollection('newsletterAdBrands');
  const [open, setOpen] = useState(false);
  const mine = brandsFor('newsletter', newsletterId, joins, brands);
  if (!mine.length && !canEdit) return null;
  return (
    <div data-testid="newsletter-ads" className="relative flex flex-wrap items-center gap-2">
      <AdBadges brands={mine} />
      {canEdit && (
        <>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="rounded border border-border px-2 py-0.5 text-xs text-primary hover:bg-bg-muted">
            {mine.length ? 'Sửa QC' : '+ Quảng cáo'}
          </button>
          {open && (
            <div role="dialog" aria-label="Chọn nhãn hàng quảng cáo" className="absolute left-0 top-full z-20 mt-1 max-w-md rounded-lg border border-border bg-surface p-2 shadow-lg">
              <AdBrandPicker brands={brands} value={mine.map((b) => b.id)} onChange={(ids) => setBrands('newsletter', newsletterId, ids)} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
