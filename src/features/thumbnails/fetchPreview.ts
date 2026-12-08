import { db, reloadCollection } from '@/data';
import { isSupabaseMode, supabase } from '@/data/supabaseClient';
import type { ContentLink, ContentLinkPlatform } from '@/types';
import { detectPlatform } from '@/features/highlights/links';
import { youtubeId, youtubeThumbUrl } from './youtube';

export const THUMB_STALE_DAYS = 30;

export function isThumbStale(link: Pick<ContentLink, 'fetchedAt'>, now = Date.now()): boolean {
  if (!link.fetchedAt) return false;
  const t = Date.parse(link.fetchedAt);
  return Number.isFinite(t) && now - t > THUMB_STALE_DAYS * 86_400_000;
}

/** Platforms whose pages cannot be scraped for a thumbnail: the user must upload an image. */
export const MANUAL_ONLY_PLATFORMS: readonly ContentLinkPlatform[] = ['facebook', 'instagram', 'threads'];
export const isManualOnlyUrl = (url: string): boolean => MANUAL_ONLY_PLATFORMS.includes(detectPlatform(url));

export interface FetchPreviewOptions {
  /** Retry even if a thumbnail already exists. */
  force?: boolean;
}

/**
 * Fetch a thumbnail for a saved content link. Manual thumbnails are never overwritten.
 * YouTube is resolved client-side (no network); other platforms go through the `link-preview`
 * Edge Function in Supabase mode and are skipped in local mode.
 */
export async function fetchPreview(link: ContentLink, opts: FetchPreviewOptions = {}): Promise<{ manualOnly: boolean }> {
  const none = { manualOnly: false };
  const current = db.get('contentLinks', link.id) ?? link;
  if (current.thumbSource === 'manual') return none;
  if (!opts.force && current.thumbnailUrl && !current.fetchError && !isThumbStale(current)) return none;

  const id = youtubeId(current.url);
  // Local mode only: in Supabase mode the Edge Function also fills title/published_at/duration and stores a copy.
  if (id && !(isSupabaseMode && supabase)) {
    db.update('contentLinks', current.id, {
      thumbnailUrl: youtubeThumbUrl(id),
      thumbSource: 'auto',
      fetchedAt: new Date().toISOString(),
      fetchError: null,
    });
    return none;
  }
  if (isManualOnlyUrl(current.url)) return { manualOnly: true };
  if (!isSupabaseMode || !supabase) return none;

  const { data, error } = await supabase.functions.invoke('link-preview', { body: { linkId: current.id } });
  if (error) {
    db.update('contentLinks', current.id, { fetchError: error.message || 'Không lấy được ảnh xem trước' });
    return none;
  }
  await reloadCollection('contentLinks');
  return { manualOnly: !!(data as { manualOnly?: boolean } | null)?.manualOnly };
}
