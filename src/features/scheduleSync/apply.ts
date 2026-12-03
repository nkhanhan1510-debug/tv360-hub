import { db } from '@/data';
import { nowISO } from '@/lib/time';
import { norm } from '@/pages/matches/lib/pure';
import type { Competition, ID, Match, Sport } from '@/types';
import { reconcile, sheetMetaOf, type ReconcileOptions } from './reconcile';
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
const TAG = { action: 'sync', note: 'schedule-sync' };

function sportFor(competitionName: string): Sport {
  const rule = SPORT_RULES.find((r) => r.test.test(competitionName))!;
  const sports = db.list('sports');
  const found = sports.find((s) => rule.names.includes(norm(s.name)));
  return found ?? db.insert('sports', { ...rule.create, sortOrder: sports.length, isActive: true }, TAG);
}

/** Fresh read right before insert so a competition created meanwhile (other client/tab) is reused. */
function competitionFor(name: string): Competition {
  const n = norm(name);
  const hit = db.list('competitions').find((c) => norm(c.name) === n || norm(c.shortName) === n);
  if (hit) return hit;
  const sport = sportFor(name);
  return db.insert(
    'competitions',
    {
      sportId: sport.id,
      name,
      shortName: name,
      primaryColor: DEFAULT_COMP_COLOR,
      defaultChannelIds: [],
      defaultPlatformIds: [],
      licenseStatus: 'active',
      sortOrder: db.list('competitions').length,
      isActive: true,
    },
    TAG,
  );
}

function participantFor(name: string | undefined, sportId: ID): ID | null {
  if (!name) return null;
  const n = norm(name);
  const hit = db.list('participants').find((p) => p.sportId === sportId && norm(p.name) === n);
  if (hit) return hit.id;
  return db.insert('participants', { sportId, name, shortName: '', logoUrl: '', country: '', isActive: true }, TAG).id;
}

function createMatch(r: ParsedScheduleRow): void {
  const comp = competitionFor(r.competition);
  db.insert(
    'matches',
    {
      competitionId: comp.id,
      seasonId: null,
      stageId: null,
      homeParticipantId: participantFor(r.home, comp.sportId),
      awayParticipantId: participantFor(r.away, comp.sportId),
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
      priorityOverride: null,
      sheetMeta: sheetMetaOf(r),
      sheetMissingAt: null,
    },
    TAG,
  );
}

/** Write a plan through `db`. Touches only sheet-owned fields. */
export function applyPlan(plan: SyncPlan, now: string = nowISO()): SyncResult {
  for (const r of plan.creates) createMatch(r);

  const patches = new Map<ID, Partial<Match>>();
  for (const u of plan.updates) patches.set(u.matchId, { ...u.patch });
  for (const id of plan.restored) patches.set(id, { ...(patches.get(id) ?? {}), sheetMissingAt: null });
  for (const id of plan.missing) patches.set(id, { sheetMissingAt: now });
  for (const [id, patch] of patches) db.update('matches', id, patch, TAG);

  return { created: plan.creates.length, updated: plan.updates.length, missing: plan.missing.length, restored: plan.restored.length };
}

/** Plan against the live store (adds content links + tombstones). */
export function planSync(rows: ParsedScheduleRow[], opts: ReconcileOptions = {}): SyncPlan {
  return reconcile(db.list('matches'), db.list('competitions'), rows, { contentLinks: db.list('contentLinks'), ignoredKeys: getIgnoredKeys(), ...opts });
}

/** reconcile + apply against the live store. */
export function syncRows(rows: ParsedScheduleRow[], opts?: ReconcileOptions, now?: string): SyncResult {
  return applyPlan(planSync(rows, opts), now);
}
