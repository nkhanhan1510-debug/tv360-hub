/** Link slots of a poster (ContentLink.slot where ownerType = 'poster'): one per platform. */
export const POSTER_LINK_SLOTS = ['facebook', 'instagram', 'tiktok', 'youtube', 'threads', 'other'] as const;
export type PosterLinkSlot = (typeof POSTER_LINK_SLOTS)[number];
