import { AtSign, ExternalLink, Facebook, Globe, Instagram, Music2, Youtube } from 'lucide-react';
import type { ContentLink, Poster, PosterType } from '@/types';

export const PLATFORM_ICON: Record<string, typeof Globe> = {
  facebook: Facebook,
  youtube: Youtube,
  tiktok: Music2,
  instagram: Instagram,
  threads: AtSign,
  other: Globe,
};

export const isSafeHttps = (raw: string | null | undefined): boolean => {
  if (!raw) return false;
  try {
    return new URL(raw.trim()).protocol === 'https:';
  } catch {
    return false;
  }
};

export const FALLBACK_TYPE_COLOR = '#64748b';

/** Thumbnail resolution: own thumbnail, else first link thumbnail, else null (caller draws placeholder). */
export function posterThumb(poster: Poster, links: readonly ContentLink[]): string | null {
  const cands = [poster.thumbnailUrl, ...links.map((l) => l.thumbnailUrl)];
  return cands.find((u): u is string => !!u && (u.startsWith('data:image/') || isSafeHttps(u))) ?? null;
}

export function Thumb({ url, type }: { url: string | null; type?: PosterType }) {
  if (url) return <img src={url} alt="" className="h-full w-full object-cover" />;
  return (
    <div
      data-testid="poster-placeholder"
      className="flex h-full w-full items-center justify-center text-xs font-semibold text-white"
      style={{ backgroundColor: type?.color || FALLBACK_TYPE_COLOR }}
    >
      {type?.name ?? 'Poster'}
    </div>
  );
}

export function PlatformLinks({ links }: { links: readonly ContentLink[] }) {
  const safe = links.filter((l) => isSafeHttps(l.url));
  if (!safe.length) return <span className="text-xs text-fg-muted">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      {safe.map((l) => {
        const Icon = PLATFORM_ICON[l.platform] ?? ExternalLink;
        return (
          <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" title={l.platform} aria-label={l.platform} className="text-fg-muted hover:text-primary">
            <Icon size={14} />
          </a>
        );
      })}
    </span>
  );
}
