import { sameJson } from '@/lib/sameJson';
import { localDateStr } from '@/lib/time';
import { norm } from '@/pages/matches/lib/pure';
import { normCompetition } from './competitionAlias';
import type { Competition, ContentLink, ID, Match } from '@/types';
import type { ParsedScheduleRow, SyncPlan, SyncUpdate } from './types';

/** Max days a row's date may move and still be recognised as the same match (date edited in the sheet). */
export const DATE_FALLBACK_DAYS = 7;

export interface ReconcileOptions {
  /** false when the data source carries no colors (gviz) -> never touch sheetHot */
  hotKnown?: boolean;
  /** all content links; matches with links are never fallback candidates */
  contentLinks?: ContentLink[];
  /** tabs parsed OK this run; only their matches may be flagged missing (undefined = all) */
  activeTabs?: Set<string>;
  /** syncKeys deleted on web: never recreated */
  ignoredKeys?: Iterable<string>;
  /** 'YYYY-MM-DD': matches dated before this are never flagged missing */
  cutoff?: string;
}

const dayDiff = (a: string, b: string): number => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

export { sameJson };

/** Same instant (ISO strings may differ in format, e.g. ms / offset). */
const sameInstant = (a: string, b: string): boolean => a === b || (!Number.isNaN(Date.parse(a)) && Date.parse(a) === Date.parse(b));


/** sheetMeta to persist: parsed meta plus `dateInferred: 'true'` when the date was inferred (absent otherwise). */
export function sheetMetaOf(r: ParsedScheduleRow): Record<string, string> {
  return r.dateInferred ? { ...r.meta, dateInferred: 'true' } : r.meta;
}

/** Fields owned by the sheet. Never includes priorityOverride, assignments or links. */
function diffPatch(m: Match, r: ParsedScheduleRow, hotKnown: boolean): Partial<Match> {
  const p: Partial<Match> = {};
  if (m.title !== r.title) p.title = r.title;
  if (!sameInstant(m.startAt, r.startAt)) p.startAt = r.startAt;
  if (m.durationMin !== r.durationMin) p.durationMin = r.durationMin;
  if (m.syncKey !== r.syncKey) p.syncKey = r.syncKey;
  if (m.sheetRow !== r.sheetRow) p.sheetRow = r.sheetRow;
  if (r.exclusive !== undefined && !!m.isExclusive !== r.exclusive) p.isExclusive = r.exclusive;
  if (hotKnown && !!m.sheetHot !== r.hot) p.sheetHot = r.hot;
  if (!sameJson(m.sheetMeta, sheetMetaOf(r))) p.sheetMeta = sheetMetaOf(r);
  return p;
}

/** Pure: (existing matches, competitions, parsed rows) -> plan. */
export function reconcile(matches: Match[], competitions: Competition[], rows: ParsedScheduleRow[], opts: ReconcileOptions = {}): SyncPlan {
  const hotKnown = opts.hotKnown ?? true;
  const ignored = new Set(opts.ignoredKeys ?? []);
  const linked = new Set((opts.contentLinks ?? []).filter((l) => l.ownerType === 'match').map((l) => l.ownerId));
  // duplicate keys (same comp/date/title twice): keep the first; the unique index would reject the rest
  const seen = new Set<string>();
  const duplicates: ParsedScheduleRow[] = [];
  const uniq = rows.filter((r) => {
    if (seen.has(r.syncKey)) {
      duplicates.push(r);
      return false;
    }
    seen.add(r.syncKey);
    return true;
  });

  const byKey = new Map<string, Match>();
  for (const m of matches) if (m.syncKey) byKey.set(m.syncKey, m);
  const compNames = new Map(competitions.map((c) => [c.id, [normCompetition(c.name), normCompetition(c.shortName)]]));
  const sameComp = (m: Match, name: string) => !!compNames.get(m.competitionId)?.includes(name);

  const claimed = new Map<ID, ParsedScheduleRow>();
  const unmatched: ParsedScheduleRow[] = [];
  for (const r of uniq) {
    const m = byKey.get(r.syncKey);
    if (m && !claimed.has(m.id)) claimed.set(m.id, r);
    else if (!ignored.has(r.syncKey)) unmatched.push(r);
  }

  // fallback (date edited in the sheet): only an UNCLAIMED match absent from this read, unlinked and
  // unpublished, same comp+title within +-7d, and only when it is the single candidate. Otherwise create.
  const creates: ParsedScheduleRow[] = [];
  for (const r of unmatched) {
    const rn = normCompetition(r.competition);
    const tn = norm(r.title);
    const cands = matches.filter(
      (m) =>
        m.syncKey &&
        m.source === 'sheet' &&
        !seen.has(m.syncKey) &&
        !claimed.has(m.id) &&
        !m.publishedAt &&
        !linked.has(m.id) &&
        norm(m.title) === tn &&
        sameComp(m, rn) &&
        dayDiff(localDateStr(m.startAt), r.date) <= DATE_FALLBACK_DAYS,
    );
    if (cands.length === 1) claimed.set(cands[0].id, r);
    else creates.push(r);
  }

  const matchById = new Map(matches.map((m) => [m.id, m]));
  const updates: SyncUpdate[] = [];
  const restored: ID[] = [];
  let unchanged = 0;
  for (const [id, r] of claimed) {
    const m = matchById.get(id)!;
    const patch = diffPatch(m, r, hotKnown);
    if (m.sheetMissingAt) restored.push(id);
    if (Object.keys(patch).length) updates.push({ matchId: id, patch });
    else if (!m.sheetMissingAt) unchanged++;
  }

  const inActiveTab = (m: Match) => {
    const t = m.sheetMeta?.__sheet;
    return !opts.activeTabs || !t || opts.activeTabs.has(t);
  };
  // an empty read (outage / header change) must not flag everything missing
  const missing = uniq.length
    ? matches.filter((m) => m.source === 'sheet' && m.syncKey && !(opts.cutoff && localDateStr(m.startAt) < opts.cutoff) && !claimed.has(m.id) && !m.sheetMissingAt && inActiveTab(m)).map((m) => m.id)
    : [];

  return { creates, updates, missing, restored, unchanged, duplicates };
}
