import type {
  ContentLink,
  ContentLinkOwnerType,
  ID,
  Match,
  Newsletter,
  NewsletterClip,
  NewsletterType,
  Poster,
  ProductCategory,
  SlotCategoryMap,
  Staff,
} from '@/types';
import { localDateStr } from '@/lib/time';
import { ownerOf, resolveCategory } from './category';

export type MissingField = 'duration' | 'date' | 'image';

/** Fields a product still lacks: duration (video categories only), public date, thumbnail. */
export function missingInfo(
  link: Pick<ContentLink, 'durationSec' | 'publishedAt' | 'thumbnailUrl'>,
  category: Pick<ProductCategory, 'isVideo'> | null,
): MissingField[] {
  const out: MissingField[] = [];
  if (category?.isVideo && !link.durationSec) out.push('duration');
  if (!link.publishedAt) out.push('date');
  if (!link.thumbnailUrl) out.push('image');
  return out;
}

export interface ProductContext {
  maps: readonly SlotCategoryMap[];
  categories: readonly ProductCategory[];
  matches?: readonly Match[];
  newsletters?: readonly Newsletter[];
  newsletterTypes?: readonly NewsletterType[];
  posters?: readonly Poster[];
  clips?: readonly NewsletterClip[];
  staff?: readonly Staff[];
}

export interface ProductRow {
  linkId: ID;
  ownerType: ContentLinkOwnerType;
  /** id of the match / newsletter / poster / clip the link belongs to */
  ownerId: ID;
  slot: string;
  seq: number;
  url: string;
  title: string;
  categoryId: ID | null;
  categoryName: string;
  isVideo: boolean;
  durationSec: number | null;
  /** VN date 'YYYY-MM-DD' or null */
  publishedAt: string | null;
  /** effective maker (staff id) */
  staffId: ID | null;
  staffName: string;
  thumbnailUrl: string | null;
  missing: MissingField[];
  /** what the link belongs to: match title / newsletter date + type / poster title / clip title */
  sourceLabel: string;
}

export const UNCATEGORISED = 'Chưa phân loại';

interface LabelIndex {
  match: Map<string, string>;
  poster: Map<string, string>;
  clip: Map<string, string>;
  newsletter: Map<string, NonNullable<ProductContext['newsletters']>[number]>;
  types: Map<string, string>;
}
const byId = <T extends { id: string }>(xs: readonly T[] | undefined) => new Map((xs ?? []).map((x) => [x.id, x]));
function labelIndex(ctx: ProductContext): LabelIndex {
  const titles = (xs: readonly { id: string; title: string }[] | undefined) => new Map((xs ?? []).map((x) => [x.id, x.title]));
  return {
    match: titles(ctx.matches),
    poster: titles(ctx.posters),
    clip: titles(ctx.clips),
    newsletter: byId(ctx.newsletters),
    types: new Map((ctx.newsletterTypes ?? []).map((t) => [t.id, t.name])),
  };
}

function sourceLabelOf(link: ContentLink, idx: LabelIndex): string {
  switch (link.ownerType) {
    case 'match':
      return idx.match.get(link.ownerId) ?? '';
    case 'poster':
      return idx.poster.get(link.ownerId) ?? '';
    case 'clip':
      return idx.clip.get(link.ownerId) ?? '';
    case 'newsletter': {
      const n = idx.newsletter.get(link.ownerId);
      if (!n) return '';
      const [y, mo, d] = n.date.split('-');
      const type = (n.typeId ? idx.types.get(n.typeId) : undefined);
      return [`${d}/${mo}/${y} ${n.time}`, type].filter(Boolean).join(' ');
    }
  }
}

/** Every link with a URL is one product; links without URL are skipped. */
export function productsFromLinks(links: readonly ContentLink[], ctx: ProductContext): ProductRow[] {
  const idx = labelIndex(ctx);
  const staffName = new Map((ctx.staff ?? []).map((s) => [s.id, s.displayName]));
  return links
    .filter((l) => l.url && l.url.trim())
    .map((l) => {
      const cat = resolveCategory(l, ctx.maps, ctx.categories);
      const staffId = ownerOf(l);
      const label = sourceLabelOf(l, idx);
      return {
        linkId: l.id,
        ownerType: l.ownerType,
        ownerId: l.ownerId,
        slot: l.slot,
        seq: l.seq ?? 1,
        url: l.url,
        title: l.title?.trim() || label,
        categoryId: cat?.id ?? null,
        categoryName: cat?.name ?? UNCATEGORISED,
        isVideo: cat?.isVideo ?? false,
        durationSec: l.durationSec ?? null,
        publishedAt: l.publishedAt ?? null,
        staffId,
        staffName: (staffId && staffName.get(staffId)) || '',
        thumbnailUrl: l.thumbnailUrl ?? null,
        missing: missingInfo(l, cat),
        sourceLabel: label,
      };
    });
}

/** 'YYYY-MM' of a product's public date (null when no date). */
export const monthOfProduct = (p: Pick<ProductRow, 'publishedAt'>): string | null => (p.publishedAt ? p.publishedAt.slice(0, 7) : null);

/** Products published in the VN month `ym` ('YYYY-MM' or {year, month}). */
export function filterByMonth<T extends Pick<ProductRow, 'publishedAt'>>(rows: readonly T[], ym: string | { year: number; month: number }): T[] {
  const key = typeof ym === 'string' ? ym : `${ym.year}-${String(ym.month).padStart(2, '0')}`;
  return rows.filter((r) => monthOfProduct(r) === key);
}

/** Today's VN date, the default public date. */
export const todayVN = (): string => localDateStr(new Date());
