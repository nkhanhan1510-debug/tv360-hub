import { db, reloadCollection } from '@/data';
import { isSupabaseMode, supabase } from '@/data/supabaseClient';
import type { ContentLink } from '@/types';
import { youtubeId, youtubeThumbUrl } from './youtube';

export const THUMB_STALE_DAYS = 30;

export function isThumbStale(link: Pick<ContentLink, 'fetchedAt'>, now = Date.now()): boolean {
  if (!link.fetchedAt) return false;
  const t = Date.parse(link.fetchedAt);
  return Number.isFinite(t) && now - t > THUMB_STALE_DAYS * 86_400_000;
}

export interface FetchPreviewOptions {
  /** Retry even if a thumbnail already exists. */
  force?: boolean;
}

/**
 * Fetch a thumbnail for a saved content link. Manual thumbnails are never overwritten.
 * YouTube is resolved client-side (no network); other platforms go through the `link-preview`
 * Edge Function in Supabase mode and are skipped in local mode.
 */
export async function fetchPreview(link: ContentLink, opts: FetchPreviewOptions = {}): Promise<void> {
  const current = db.get('contentLinks', link.id) ?? link;
  if (current.thumbSource === 'manual') return;
  if (!opts.force && current.thumbnailUrl && !current.fetchError && !isThumbStale(current)) return;

  const id = youtubeId(current.url);
  if (id) {
    db.update('contentLinks', current.id, {
      thumbnailUrl: youtubeThumbUrl(id),
      thumbSource: 'auto',
      fetchedAt: new Date().toISOString(),
      fetchError: null,
    });
    return;
  }
  if (!isSupabaseMode || !supabase) return;

  const { error } = await supabase.functions.invoke('link-preview', { body: { linkId: current.id } });
  if (error) {
    db.update('contentLinks', current.id, { fetchError: error.message || 'Không lấy được ảnh xem trước' });
    return;
  }
  await reloadCollection('contentLinks');
}
