import type { ContentLink, ID, NewsletterClip, NewsletterTask } from '@/types';

export interface NewsletterProgress {
  done: number;
  total: number;
  pct: number;
}

export function newsletterProgress(newsletterId: ID, tasks: NewsletterTask[]): NewsletterProgress {
  const mine = tasks.filter((t) => t.newsletterId === newsletterId);
  const done = mine.filter((t) => !!t.doneAt).length;
  return { done, total: mine.length, pct: mine.length ? Math.round((done / mine.length) * 100) : 0 };
}

const hasUrl = (l: ContentLink) => l.url.trim() !== '';

/** Clips with no non-empty clip link. */
export function clipsMissingLinks(clips: NewsletterClip[], links: ContentLink[]): NewsletterClip[] {
  const linked = new Set(links.filter((l) => l.ownerType === 'clip' && hasUrl(l)).map((l) => l.ownerId));
  return clips.filter((c) => !linked.has(c.id));
}

/** Ready to publish = has a horizontal (youtube/facebook) newsletter link. */
export function isReadyToPublish(newsletterId: ID, links: ContentLink[]): boolean {
  return links.some(
    (l) => l.ownerType === 'newsletter' && l.ownerId === newsletterId && hasUrl(l) && (l.slot === 'youtube' || l.slot === 'facebook'),
  );
}
