import { db } from '@/data';
import { nowISO } from '@/lib/time';
import { norm } from '@/pages/matches/lib/pure';
import type { Competition, ID, Match, Participant, Sport } from '@/types';
import { reconcile, sheetMetaOf, type ReconcileOptions } from './reconcile';
import { normCompetition, resolveCompetition } from './competitionAlias';
import { makeShortName } from './shortName';
import { readSyncSettings } from './syncState';
import { getIgnoredKeys } from './tombstone';
import type { ParsedScheduleRow, SyncPlan, SyncResult } from './types';

/**
 * Sport of an auto-created competition. First matching rule wins (last = default). Easy to change.
 * `names` = normalized names of existing sport records to reuse; `create` = record made when none matches.
 */
export const SPORT_RULES: { test: RegExp; names: string[]; create: { name: string; eventKind: Sport['eventKind']; defaultDurationMin: number } }[] = [
  { test: /\b(f1|formula\s*1|formula\s*one)\b/i, names: ['formula 1', 'f1', 'dua xe', 'motorsport'], create: { name: 'Đua xe', eventKind: 'race', defaultDurationMin: 150 } },
  { test: /futsal/i, names: ['futsal'], create: { name: 'Futsal', eventKind: 'head_to_head', defaultDurationMin: 90 } },
  { test: /.*/, names: ['bong da', 'football', 'soccer'], create: { name: 'Bóng đá', eventKind: 'head_to_head', defaultDurationMin: 120 } },
];

const DEFAULT_COMP_COLOR = '#64748B';

/** Rows auto-created during one apply; flushed in bulk (sports -> competitions -> participants -> matches). */
interface Pending {
  sports: Sport[];
  competitions: Competition[];
  participants: Participant[];
}

const newId = (): ID => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

function sportFor(competitionName: string, p: Pending): Sport {
  const rule = SPORT_RULES.find((r) => r.test.test(competitionName))!;
  const sports = [...db.list('sports'), ...p.sports];
  const found = sports.find((s) => rule.names.includes(norm(s.name)));
  if (found) return found;
  const sport = { id: newId(), ...rule.create, sortOrder: sports.length, isActive: true } as Sport;
  p.sports.push(sport);
  return sport;
}

/** Looks at store + rows pending in this run so a competition is created once. */
function competitionFor(name: string, aliases: Record<string, ID> | undefined, p: Pending): Competition {
  const all = [...db.list('competitions'), ...p.competitions];
  const hit = resolveCompetition(name, aliases, all);
  if (hit) return hit;
  const sport = sportFor(name, p);
  const comp = {
    id: newId(),
    sportId: sport.id,
    name,
    shortName: makeShortName(name, all.map((c) => c.shortName)),
    primaryColor: DEFAULT_COMP_COLOR,
    defaultChannelIds: [],
    defaultPlatformIds: [],
    licenseStatus: 'active',
    sortOrder: all.length,
    isActive: true,
  } as unknown as Competition;
  p.competitions.push(comp);
  return comp;
}

function participantFor(name: string | undefined, sportId: ID, p: Pending): ID | null {
  if (!name) return null;
  const n = norm(name);
  const hit = [...db.list('participants'), ...p.participants].find((x) => x.sportId === sportId && norm(x.name) === n);
  if (hit) return hit.id;
  const created = { id: newId(), sportId, name, shortName: '', logoUrl: '', country: '', isActive: true } as Participant;
  p.participants.push(created);
  return created.id;
}

function matchFromRow(r: ParsedScheduleRow, aliases: Record<string, ID> | undefined, p: Pending): Omit<Match, 'id' | 'createdAt' | 'updatedAt'> {
  const comp = competitionFor(r.competition, aliases, p);
  return {
    competitionId: comp.id,
    seasonId: null,
    stageId: null,
    homeParticipantId: participantFor(r.home, comp.sportId, p),
    awayParticipantId: participantFor(r.away, comp.sportId, p),
    title: r.title,
    startAt: r.startAt,
    durationMin: r.durationMin,
    bufferBeforeMin: 0,
    bufferAfterMin: 0,
    channelIds: [],
    platformIds: [...comp.defaultPlatformIds],
    requiredStaff: 1,
    priority: 'normal',
    status: 'scheduled',
    note: '',
    source: 'sheet',
    createdBy: db.actorId(),
    syncKey: r.syncKey,
    sheetRow: r.sheetRow,
    sheetHot: r.hot,
    isExclusive: r.exclusive ?? false,
    priorityOverride: null,
    sheetMeta: sheetMetaOf(r),
    sheetMissingAt: null,
  } as Omit<Match, 'id' | 'createdAt' | 'updatedAt'>;
}

const NO_LOG = { log: false } as const;

export interface ApplyDetails {
  tabs?: string[];
  skippedCount?: number;
}

function prepare(plan: SyncPlan) {
  const aliases = readSyncSettings().competitionAliases;
  const pending: Pending = { sports: [], competitions: [], participants: [] };
  const newMatches = plan.creates.map((r) => matchFromRow(r, aliases, pending));
  return { pending, newMatches };
}

const resultOf = (plan: SyncPlan): SyncResult => ({ created: plan.creates.length, updated: plan.updates.length, missing: plan.missing.length, restored: plan.restored.length });

/** Patches to existing matches + the ONE summary log (none when nothing changed). */
function finish(plan: SyncPlan, result: SyncResult, now: string, details: ApplyDetails) {
  const patches = new Map<ID, Partial<Match>>();
  for (const u of plan.updates) patches.set(u.matchId, { ...u.patch });
  for (const id of plan.restored) patches.set(id, { ...(patches.get(id) ?? {}), sheetMissingAt: null });
  for (const id of plan.missing) patches.set(id, { sheetMissingAt: now });
  db.updateMany('matches', [...patches].map(([id, patch]) => ({ id, patch })), NO_LOG);

  if (result.created + result.updated + result.missing + result.restored > 0) {
    db.logActivity({
      action: 'sync',
      entity: 'matches',
      summary: `Đồng bộ Sheet: +${result.created} mới, ${result.updated} cập nhật, ${result.missing} ẩn, ${result.restored} khôi phục`,
      details: { tabs: details.tabs ?? [], skippedCount: details.skippedCount ?? 0 },
    });
  }
}

/** Write a plan through `db` in bulk (fire-and-forget persistence; local mode / tests). Production sync uses applyPlanAsync. */
export function applyPlan(plan: SyncPlan, now: string = nowISO(), details: ApplyDetails = {}): SyncResult {
  const result = resultOf(plan);
  const { pending, newMatches } = prepare(plan);
  db.insertMany('sports', pending.sports as never, NO_LOG);
  db.insertMany('competitions', pending.competitions as never, NO_LOG);
  db.insertMany('participants', pending.participants as never, NO_LOG);
  db.insertMany('matches', newMatches, NO_LOG);
  finish(plan, result, now, details);
  return result;
}

/**
 * Like applyPlan, but each insert is awaited in FK dependency order (sports -> competitions -> participants -> matches)
 * so a match can never reach the backend before its competition. If a step fails, dependent inserts and the summary
 * log are skipped and a single `error` is returned (counts zeroed; updates are skipped too and retried next sync).
 */
export async function applyPlanAsync(plan: SyncPlan, now: string = nowISO(), details: ApplyDetails = {}): Promise<SyncResult> {
  const result = resultOf(plan);
  const { pending, newMatches } = prepare(plan);
  try {
    await db.insertManyAsync('sports', pending.sports as never, NO_LOG);
    await db.insertManyAsync('competitions', pending.competitions as never, NO_LOG);
    await db.insertManyAsync('participants', pending.participants as never, NO_LOG);
    await db.insertManyAsync('matches', newMatches, NO_LOG);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { created: 0, updated: 0, missing: 0, restored: 0, error: `Đồng bộ thất bại khi tạo dữ liệu mới: ${msg}` };
  }
  finish(plan, result, now, details);
  return result;
}

/** Names (normalized key -> first spelling) of competitions that applying `plan` would auto-create. */
export function newCompetitionNames(plan: SyncPlan): string[] {
  const aliases = readSyncSettings().competitionAliases;
  const comps = db.list('competitions');
  const out = new Map<string, string>();
  for (const r of plan.creates) if (!resolveCompetition(r.competition, aliases, comps)) out.set(normCompetition(r.competition), r.competition);
  return [...out.values()];
}

/** Plan against the live store (adds content links + tombstones). */
export function planSync(rows: ParsedScheduleRow[], opts: ReconcileOptions = {}): SyncPlan {
  return reconcile(db.list('matches'), db.list('competitions'), rows, { contentLinks: db.list('contentLinks'), ignoredKeys: getIgnoredKeys(), ...opts });
}

/** reconcile + apply against the live store. */
export function syncRows(rows: ParsedScheduleRow[], opts?: ReconcileOptions, now?: string): SyncResult {
  return applyPlan(planSync(rows, opts), now);
}
