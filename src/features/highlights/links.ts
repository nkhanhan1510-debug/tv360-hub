import { MATCH_LINK_SLOTS } from '@/types';
import type { ContentLinkPlatform, MatchLinkSlot } from '@/types';

export const MATCH_LINK_SLOT_LABEL: Record<MatchLinkSlot, string> = {
  poster_result: 'Poster kết quả',
  hl_youtube: 'Highlight YouTube',
  hl_facebook: 'Highlight Facebook',
  hl_vertical_facebook: 'Highlight dọc Facebook',
  hl_vertical_tiktok: 'Highlight dọc TikTok',
  km_facebook: 'Key moment Facebook',
  km_youtube: 'Key moment YouTube',
  km_tiktok: 'Key moment TikTok',
};

/** Slots in display order with labels. */
export const MATCH_LINK_SLOT_LIST: ReadonlyArray<{ slot: MatchLinkSlot; label: string; multi?: boolean }> = MATCH_LINK_SLOTS.map(
  (slot) => ({ slot, label: MATCH_LINK_SLOT_LABEL[slot], ...(slot.startsWith('km_') ? { multi: true } : {}) }),
);

const HOSTS: ReadonlyArray<[ContentLinkPlatform, readonly string[]]> = [
  ['youtube', ['youtube.com', 'youtu.be']],
  ['facebook', ['facebook.com', 'fb.watch', 'fb.com']],
  ['tiktok', ['tiktok.com']],
  ['instagram', ['instagram.com']],
  ['threads', ['threads.net', 'threads.com']],
];

function hostOf(url: string): string | null {
  const raw = url.trim();
  if (!raw) return null;
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Platform from URL host (subdomains such as m., www., vm. included). */
export function detectPlatform(url: string): ContentLinkPlatform {
  const host = hostOf(url);
  if (!host) return 'other';
  for (const [platform, domains] of HOSTS) {
    if (domains.some((d) => host === d || host.endsWith(`.${d}`))) return platform;
  }
  return 'other';
}

const EXPECTED: Record<MatchLinkSlot, ContentLinkPlatform | null> = {
  poster_result: null,
  hl_youtube: 'youtube',
  hl_facebook: 'facebook',
  hl_vertical_facebook: 'facebook',
  hl_vertical_tiktok: 'tiktok',
  km_facebook: 'facebook',
  km_youtube: 'youtube',
  km_tiktok: 'tiktok',
};

/** Expected platform of a slot, or null when any platform is fine (poster). */
export function expectedPlatform(slot: MatchLinkSlot): ContentLinkPlatform | null {
  return EXPECTED[slot];
}

/** True when the URL's platform differs from the slot's expected platform. */
export function isPlatformMismatch(slot: MatchLinkSlot, url: string): boolean {
  const expected = expectedPlatform(slot);
  return expected !== null && detectPlatform(url) !== expected;
}
