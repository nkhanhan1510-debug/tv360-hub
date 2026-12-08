import { localDateStr } from '@/lib/time';
import type { CollectionName, EntityMap } from '@/types';

export const RETENTION_BACKUP_COLLECTIONS = [
  'matches', 'assignments', 'matchAdBrands',
  'newsletters', 'newsletterTasks', 'newsletterClips', 'newsletterAdBrands',
  'posters', 'contentLinks',
] as const satisfies readonly CollectionName[];
type C = (typeof RETENTION_BACKUP_COLLECTIONS)[number];
export type RetentionState = { [K in C]: EntityMap[K][] };

export interface RetentionBackup {
  exportedAt: string;
  month: string;
  cutoff: string;
  counts: Record<C, number>;
  data: RetentionState;
}

export const retentionBackupFileName = ({ year, month }: { year: number; month: number }) => `SAOLUU_T${month}_${year}.json`;

/** Collect everything belonging to the VN month {year, month}. `cutoff` is informational. */
export function buildRetentionBackup(
  state: RetentionState,
  { year, month }: { year: number; month: number },
  cutoff: string,
  now: Date = new Date(),
): RetentionBackup {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const inMonth = (d?: string | null) => !!d && d.startsWith(prefix);

  const matches = state.matches.filter((m) => inMonth(localDateStr(m.startAt)));
  const matchIds = new Set(matches.map((m) => m.id));
  const newsletters = state.newsletters.filter((n) => inMonth(n.date));
  const nlIds = new Set(newsletters.map((n) => n.id));
  const newsletterClips = state.newsletterClips.filter((c) => nlIds.has(c.newsletterId));
  const clipIds = new Set(newsletterClips.map((c) => c.id));
  const posters = state.posters.filter((p) => inMonth(p.publishDate));
  const posterIds = new Set(posters.map((p) => p.id));

  const ownerIds = { match: matchIds, newsletter: nlIds, clip: clipIds, poster: posterIds };
  const contentLinks = state.contentLinks.filter((l) => ownerIds[l.ownerType]?.has(l.ownerId) || inMonth(l.publishedAt));

  const data: RetentionState = {
    matches,
    assignments: state.assignments.filter((a) => matchIds.has(a.matchId)),
    matchAdBrands: state.matchAdBrands.filter((x) => matchIds.has(x.matchId)),
    newsletters,
    newsletterTasks: state.newsletterTasks.filter((t) => nlIds.has(t.newsletterId)),
    newsletterClips,
    newsletterAdBrands: state.newsletterAdBrands.filter((x) => nlIds.has(x.newsletterId)),
    posters,
    contentLinks,
  };
  const counts = Object.fromEntries(RETENTION_BACKUP_COLLECTIONS.map((k) => [k, data[k].length])) as Record<C, number>;
  return { exportedAt: now.toISOString(), month: prefix, cutoff, counts, data };
}
