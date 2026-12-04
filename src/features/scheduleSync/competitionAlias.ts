import { norm } from '@/pages/matches/lib/pure';
import type { Competition, ID } from '@/types';
import type { ParsedScheduleRow } from './types';

/** Case/accent/whitespace/punctuation-insensitive key of a sheet competition name. */
export const normCompetition = (s: string | null | undefined): string =>
  norm(s).replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export interface SeenCompetitionName {
  key: string;
  name: string;
  count: number;
}

/** Competition for a raw sheet name: alias map -> existing (same normalized name/shortName) -> null (would be created). */
export function resolveCompetition(rawName: string, aliases: Record<string, ID> | undefined, competitions: Competition[]): Competition | null {
  const key = normCompetition(rawName);
  const aliased = aliases?.[key];
  if (aliased) {
    const hit = competitions.find((c) => c.id === aliased);
    if (hit) return hit;
  }
  return competitions.find((c) => normCompetition(c.name) === key || normCompetition(c.shortName) === key) ?? null;
}

/** Distinct normalized names (first spelling wins) with row counts. */
export function seenNamesFromRows(rows: Pick<ParsedScheduleRow, 'competition'>[]): SeenCompetitionName[] {
  const m = new Map<string, SeenCompetitionName>();
  for (const r of rows) {
    const key = normCompetition(r.competition);
    const cur = m.get(key);
    if (cur) cur.count++;
    else m.set(key, { key, name: r.competition, count: 1 });
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Seen names that would auto-create a new competition. */
export function pendingNewNames(seen: SeenCompetitionName[] | undefined, aliases: Record<string, ID> | undefined, competitions: Competition[]): SeenCompetitionName[] {
  return (seen ?? []).filter((s) => !resolveCompetition(s.name, aliases, competitions));
}
