import { localDateStr } from '@/lib/time';
import type { ContentLink, DateStr, ID, Match } from '@/types';
import { inDateRange } from './filters';

export interface ResultPoster {
  link: ContentLink;
  match: Match;
}

export interface ResultPosterFilter {
  competitionId?: ID | null;
  from?: DateStr | null;
  to?: DateStr | null;
}

/** Read-only "result posters": match links in slot `poster_result`, newest match first. Range is by VN match date. */
export function resultPosters(
  links: readonly ContentLink[],
  matches: readonly Match[],
  f: ResultPosterFilter = {},
): ResultPoster[] {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const out: ResultPoster[] = [];
  for (const link of links) {
    if (link.ownerType !== 'match' || link.slot !== 'poster_result' || !link.url.trim()) continue;
    const match = byId.get(link.ownerId);
    if (!match) continue;
    if (f.competitionId && match.competitionId !== f.competitionId) continue;
    if (!inDateRange(localDateStr(match.startAt), f.from, f.to)) continue;
    out.push({ link, match });
  }
  return out.sort((a, b) => b.match.startAt.localeCompare(a.match.startAt));
}
