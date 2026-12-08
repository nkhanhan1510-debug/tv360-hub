import type { ProductRow } from '@/features/products';
import type { ID, Newsletter, NewsletterClip } from '@/types';

/** Where a product's source lives (closest existing URL param of each page). */
export function sourceHref(row: ProductRow, newsletters: readonly Newsletter[], clips: readonly NewsletterClip[]): string {
  switch (row.ownerType) {
    case 'match':
      return `/matches?id=${row.ownerId}`;
    case 'poster':
      return `/posters?id=${row.ownerId}`;
    case 'newsletter': {
      const n = newsletters.find((x) => x.id === row.ownerId);
      return n ? `/newsletters?date=${n.date}` : '/newsletters';
    }
    case 'clip': {
      const c = clips.find((x) => x.id === row.ownerId);
      const n = c && newsletters.find((x) => x.id === (c.newsletterId as ID));
      return n ? `/newsletters?date=${n.date}` : '/newsletters';
    }
  }
}

export const MISSING_LABEL = { duration: 'thời lượng', date: 'ngày public', image: 'ảnh' } as const;

/** h:mm:ss total (hours not wrapped). */
export function formatTotal(sec: number): string {
  const t = Math.round(sec);
  const h = Math.floor(t / 3600);
  const m = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
  const ss = String(t % 60).padStart(2, '0');
  return `${h}:${m}:${ss}`;
}

export interface CategoryTotal {
  name: string;
  count: number;
  durationSec: number;
}

export function totalsByCategory(rows: readonly ProductRow[]): CategoryTotal[] {
  const map = new Map<string, CategoryTotal>();
  for (const r of rows) {
    const t = map.get(r.categoryName) ?? { name: r.categoryName, count: 0, durationSec: 0 };
    t.count += 1;
    if (r.isVideo) t.durationSec += r.durationSec ?? 0;
    map.set(r.categoryName, t);
  }
  return [...map.values()];
}
