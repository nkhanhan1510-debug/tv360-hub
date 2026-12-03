import { highlightStatus, isHot, missingRoles } from '@/features/highlights';
import type { HighlightRoleCode, HighlightStatus } from '@/features/highlights';
import type { Assignment, AssignmentRole, ContentLink, Match } from '@/types';

export const HOT_WINDOW_DAYS = 3;
export const LINK_SLOT_TOTAL = 8;
const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

export interface HotItem {
  match: Match;
  status: HighlightStatus;
  missing: HighlightRoleCode[];
  linkCount: number;
}

/** HOT matches that are running now or start within the next 3 days, sorted by start. */
export function filterHotUpcoming(matches: readonly Match[], now: Date): Match[] {
  const t = now.getTime();
  const limit = t + HOT_WINDOW_DAYS * DAY_MS;
  return matches
    .filter((m) => {
      if (m.sheetMissingAt || m.status === 'cancelled' || !isHot(m)) return false;
      const start = new Date(m.startAt).getTime();
      return start <= limit && start + m.durationMin * MIN_MS >= t;
    })
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
}

export function buildHotItems(
  matches: readonly Match[],
  assignments: readonly Assignment[],
  roles: readonly AssignmentRole[],
  links: readonly ContentLink[],
  now: Date,
): HotItem[] {
  return filterHotUpcoming(matches, now).map((match) => ({
    match,
    status: highlightStatus(match, links, now),
    missing: missingRoles(match, assignments, roles),
    linkCount: new Set(
      links.filter((l) => l.ownerType === 'match' && l.ownerId === match.id && l.url.trim() !== '').map((l) => l.slot),
    ).size,
  }));
}
