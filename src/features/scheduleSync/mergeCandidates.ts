import { db } from '@/data/store';
import { isActiveAssignment } from '@/lib/conflicts';
import { norm } from '@/pages/matches/lib/pure';
import type { ID, Match } from '@/types';

export const MERGE_MIN_SIMILARITY = 0.8;
export const MERGE_MAX_DAYS = 1;
const DAY_MS = 86_400_000;

/** A link's identity within its owner: slot + seq (seq defaults to 1). */
const linkKey = (l: { slot: string; seq?: number }): string => `${l.slot}#${l.seq ?? 1}`;
const linkLabel = (l: { slot: string; seq?: number }): string => ((l.seq ?? 1) > 1 ? linkKey(l) : l.slot);

const normTitle = (s: string): string => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 1 = identical after stripping accents/case/punctuation. */
export function titleSimilarity(a: string, b: string): number {
  const x = normTitle(a);
  const y = normTitle(b);
  const len = Math.max(x.length, y.length);
  return len === 0 ? 1 : 1 - levenshtein(x, y) / len;
}

export interface MergeCandidate {
  match: Match;
  similarity: number;
}

/** Sheet-missing matches that are likely the same match as `match` (typo fix in the Sheet title). */
export function findMergeCandidates(match: Match, allMatches: Match[]): MergeCandidate[] {
  if (match.sheetMissingAt) return [];
  const t = Date.parse(match.startAt);
  return allMatches
    .filter((m) => m.id !== match.id && m.sheetMissingAt && m.competitionId === match.competitionId && Math.abs(Date.parse(m.startAt) - t) <= MERGE_MAX_DAYS * DAY_MS)
    .map((m) => ({ match: m, similarity: titleSimilarity(m.title, match.title) }))
    .filter((c) => c.similarity >= MERGE_MIN_SIMILARITY)
    .sort((a, b) => b.similarity - a.similarity);
}

/** Candidates for many matches at once; missing matches are indexed by competition (no O(n^2) scan). */
export function indexMergeCandidates(matches: Match[]): Map<ID, MergeCandidate[]> {
  const missingByComp = new Map<ID, Match[]>();
  for (const m of matches) {
    if (!m.sheetMissingAt) continue;
    const list = missingByComp.get(m.competitionId);
    if (list) list.push(m);
    else missingByComp.set(m.competitionId, [m]);
  }
  const out = new Map<ID, MergeCandidate[]>();
  if (!missingByComp.size) return out;
  for (const m of matches) {
    const pool = missingByComp.get(m.competitionId);
    if (!pool || m.sheetMissingAt) continue;
    const found = findMergeCandidates(m, pool);
    if (found.length) out.set(m.id, found);
  }
  return out;
}

export interface MergeResult {
  movedAssignments: number;
  skippedAssignments: number;
  movedLinks: number;
  /** slots where both matches had a link; the target's link was kept */
  linkConflicts: string[];
}

/** Move assignments/links from `fromId` into `intoId`, then delete `fromId`. The old syncKey is NOT tombstoned. */
export function mergeMatches(fromId: ID, intoId: ID): MergeResult {
  const from = db.get('matches', fromId);
  const into = db.get('matches', intoId);
  if (!from || !into || fromId === intoId) throw new Error('Không thể gộp: trận không hợp lệ');
  const note = `Gộp "${from.title}" vào "${into.title}"`;
  const opts = { log: false } as const;

  const targetKeys = new Set(
    db.list('assignments').filter((a) => a.matchId === intoId && isActiveAssignment(a)).map((a) => `${a.staffId}|${a.roleId}`),
  );
  let movedAssignments = 0;
  let skippedAssignments = 0;
  for (const a of db.list('assignments').filter((x) => x.matchId === fromId && isActiveAssignment(x))) {
    const key = `${a.staffId}|${a.roleId}`;
    if (targetKeys.has(key)) {
      skippedAssignments++;
      continue;
    }
    targetKeys.add(key);
    db.update('assignments', a.id, { matchId: intoId }, opts);
    movedAssignments++;
  }

  const targetSlots = new Set(db.list('contentLinks').filter((l) => l.ownerType === 'match' && l.ownerId === intoId).map(linkKey));
  let movedLinks = 0;
  const linkConflicts: string[] = [];
  for (const l of db.list('contentLinks').filter((x) => x.ownerType === 'match' && x.ownerId === fromId)) {
    if (targetSlots.has(linkKey(l))) {
      linkConflicts.push(linkLabel(l));
      continue;
    }
    db.update('contentLinks', l.id, { ownerId: intoId }, opts);
    movedLinks++;
  }

  const patch: Partial<Match> = {};
  if (into.priorityOverride == null && from.priorityOverride != null) patch.priorityOverride = from.priorityOverride;
  if (!into.publishedAt && from.publishedAt) {
    patch.publishedAt = from.publishedAt;
    patch.publishedBy = from.publishedBy ?? null;
  }
  if (Object.keys(patch).length) db.update('matches', intoId, patch, opts);

  // Remaining (skipped/inactive) assignments and conflicting links go away with the old match.
  db.removeMany('assignments', db.list('assignments').filter((a) => a.matchId === fromId).map((a) => a.id), { log: false });
  db.removeMany('contentLinks', db.list('contentLinks').filter((l) => l.ownerType === 'match' && l.ownerId === fromId).map((l) => l.id), { log: false });
  db.remove('matches', fromId, opts);
  db.logActivity({ action: 'merge', entity: 'matches', entityId: intoId, summary: note, details: { fromId, intoId, movedAssignments, movedLinks } });
  return { movedAssignments, skippedAssignments, movedLinks, linkConflicts };
}
