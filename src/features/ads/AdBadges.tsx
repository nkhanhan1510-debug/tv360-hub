import type { AdBrand } from '@/types';
import { cn } from '@/lib/cn';
import { isSafeTvcUrl } from './lib';

export interface AdBadgesProps {
  brands: readonly AdBrand[];
  /** manager/admin: shows "Thêm link" for brands without a TVC link */
  canEdit?: boolean;
  onAddLink?: (brand: AdBrand) => void;
  /** Show at most this many badges, then "+N" (full list in the tooltip). */
  max?: number;
  className?: string;
}

const BADGE = 'inline-flex max-w-full items-center gap-1 truncate whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium';

/** "QC: <brand>" badges. Click opens the TVC link (https only) in a new tab. */
export function AdBadges({ brands, canEdit, onAddLink, max, className }: AdBadgesProps) {
  if (!brands.length) return null;
  const visible = max && brands.length > max ? brands.slice(0, max) : brands;
  const hidden = brands.slice(visible.length);
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)}>
      {visible.map((b) =>
        isSafeTvcUrl(b.tvcUrl) ? (
          <a
            key={b.id}
            href={b.tvcUrl.trim()}
            target="_blank"
            rel="noopener noreferrer"
            title={`Mở TVC ${b.name}`}
            onClick={(e) => e.stopPropagation()}
            className={cn(BADGE, 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300')}
          >
            QC: {b.name}
          </a>
        ) : (
          <span key={b.id} className="inline-flex items-center gap-1">
            <span title="Chưa có link TVC" className={cn(BADGE, 'border-border bg-bg-muted text-fg-muted')}>
              QC: {b.name}
            </span>
            {canEdit && onAddLink && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddLink(b);
                }}
                className="rounded border border-border px-1.5 py-0.5 text-[10px] text-primary hover:bg-bg-muted"
              >
                Thêm link
              </button>
            )}
          </span>
        ),
      )}
      {hidden.length > 0 && (
        <span title={hidden.map((b) => b.name).join(', ')} className={cn(BADGE, 'border-border bg-bg-muted text-fg-muted')}>
          +{hidden.length}
        </span>
      )}
    </span>
  );
}
