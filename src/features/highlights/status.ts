import type { ContentLink, Match } from '@/types';

export type HighlightStatus = 'upcoming' | 'live' | 'awaiting' | 'published';

export const HIGHLIGHT_STATUS_LABEL: Record<HighlightStatus, string> = {
  upcoming: 'Chưa diễn ra',
  live: 'Đang đá',
  awaiting: 'Đã đá – chờ public',
  published: 'Đã public',
};

const MIN_MS = 60_000;

/** Cancelled / postponed matches never produce highlights. */
export function isHighlightTracked(match: Pick<Match, 'status'>): boolean {
  return match.status !== 'cancelled' && match.status !== 'postponed';
}

function hasYoutubeHighlight(links: readonly ContentLink[], matchId: string): boolean {
  return links.some(
    (l) => l.ownerType === 'match' && l.ownerId === matchId && l.slot === 'hl_youtube' && l.url.trim() !== '',
  );
}

/**
 * Derived highlight status.
 * - published: match.publishedAt set OR a non-empty hl_youtube link (wins over everything).
 * - cancelled/postponed (not published): 'upcoming' — never live/awaiting; callers should
 *   use isHighlightTracked() / match.status to render them differently.
 * - match.status 'finished': awaiting.
 * - otherwise by time: now < start upcoming; start <= now < start+duration live; later awaiting.
 */
export function highlightStatus(
  match: Match,
  contentLinks: readonly ContentLink[],
  now: Date | number = Date.now(),
): HighlightStatus {
  if (match.publishedAt || hasYoutubeHighlight(contentLinks, match.id)) return 'published';
  if (!isHighlightTracked(match)) return 'upcoming';
  if (match.status === 'finished') return 'awaiting';
  const t = typeof now === 'number' ? now : now.getTime();
  const start = new Date(match.startAt).getTime();
  const end = start + match.durationMin * MIN_MS;
  if (t < start) return 'upcoming';
  if (t < end) return 'live';
  return 'awaiting';
}
