/**
 * Store-side import commit & undo (spec 3.4 step 4).
 */
import { db, fetchActivityLogsByNote } from '@/data';
import { checkAssignment, conflictFields, isActiveAssignment } from '@/lib/conflicts';
import { newsletterShiftsByStaff } from '@/lib/shifts';
import { notify } from '@/services/notify';
import type { Assignment, ID, ImportBatch, Match, NewEntity } from '@/types';
import { TASKS_ENABLED } from '@/lib/features';
import { buildTasks, mainRoleId, parallelLevelFor, templatesFor } from '../lib/ops';
import { norm } from '../lib/pure';
import { collectMissing, validateRows, type ImportContext, type ImportOptions, type ImportRow, type RawRow } from './parser';

export const UNDO_WINDOW_MS = 24 * 3600_000;

/** Snapshot of the store as ImportContext. */
export function storeContext(): ImportContext {
  return {
    sports: db.list('sports'),
    competitions: db.list('competitions'),
    seasons: db.list('seasons'),
    stages: db.list('stages'),
    participants: db.list('participants'),
    channels: db.list('broadcastChannels'),
    staff: db.list('staff'),
    matches: db.list('matches'),
  };
}

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export interface CommitInput {
  raw: RawRow[];
  skipped: Set<number>;
  options: ImportOptions;
  fileName: string;
  source: ImportBatch['source'];
  mapping: Record<string, string>;
  generateTasks: boolean;
}

export interface CommitResult {
  batch: ImportBatch;
  created: number;
  updated: number;
  skipped: number;
  errors: number;
  conflicts: number;
  assignments: number;
  tasks: number;
  catalog: { participants: number; stages: number; channels: number };
}

/** Create missing catalog entries for valid rows, then create/update matches, assignments and tasks. */
export function commitImport(input: CommitInput): CommitResult {
  const batchId = uuid();
  const tag = { action: 'import', note: `batch:${batchId}` };

  // 1. create missing catalog entries (needs the first validation to know competition / season)
  const first = validateRows(input.raw, storeContext(), input.options, input.skipped);
  const missing = collectMissing(first);
  const catalog = { participants: 0, stages: 0, channels: 0 };

  if (missing.channels.length) {
    const maxOrder = Math.max(0, ...db.list('broadcastChannels').map((c) => c.sortOrder));
    catalog.channels = db.insertMany(
      'broadcastChannels',
      missing.channels.map((name, i) => ({ name, code: name.replace(/\s+/g, '').toUpperCase(), note: 'Tạo khi import', sortOrder: maxOrder + i + 1, isActive: true })),
      tag,
    ).length;
  }
  // stages per season, participants per sport
  const stageKeys = new Map<string, NewEntity<'stages'>>();
  const partKeys = new Map<string, NewEntity<'participants'>>();
  const compById = new Map(db.list('competitions').map((c) => [c.id, c]));
  for (const r of first) {
    if (r.action !== 'create' && r.action !== 'update') continue;
    if (r.newStage && r.seasonId) {
      const k = `${r.seasonId}|${norm(r.newStage)}`;
      if (!stageKeys.has(k)) {
        const isGroup = /^(bang|group)?\s*[a-z]\d*$/i.test(norm(r.newStage)) || norm(r.newStage).startsWith('bang');
        stageKeys.set(k, { seasonId: r.seasonId, name: r.newStage, kind: isGroup ? 'group' : 'round', sortOrder: 100 + stageKeys.size });
      }
    }
    const sportId = r.competitionId ? compById.get(r.competitionId)?.sportId : undefined;
    if (sportId)
      for (const name of r.newParticipants) {
        const k = `${sportId}|${norm(name)}`;
        if (!partKeys.has(k)) partKeys.set(k, { sportId, name, shortName: '', logoUrl: '', country: '', isActive: true });
      }
  }
  catalog.stages = db.insertMany('stages', [...stageKeys.values()], tag).length;
  catalog.participants = db.insertMany('participants', [...partKeys.values()], tag).length;

  // 2. re-validate against the updated catalog
  const rows = validateRows(input.raw, storeContext(), input.options, input.skipped);
  const roleId = mainRoleId();
  const comps = new Map(db.list('competitions').map((c) => [c.id, c]));

  const createdMatchIds: ID[] = [];
  const createdAssignmentIds: ID[] = [];
  const createdTaskIds: ID[] = [];
  let updated = 0;
  let conflicts = 0;
  const perStaff = new Map<ID, number>();

  const staffList = db.list('staff');
  const staffById = new Map(staffList.map((s) => [s.id, s]));
  const busySlots = db.list('busySlots');
  const confirmations = db.list('availabilityConfirmations');
  const settings = db.settings();
  const newsletters = db.list('newsletters');
  const newsletterTasks = db.list('newsletterTasks');
  const nlShiftsByStaff = newsletterShiftsByStaff(newsletters, newsletterTasks, { shiftMinutes: settings.newsletter?.shiftMinutes });
  // working copies so conflicts between imported rows are detected
  const workMatches: Match[] = [...db.list('matches')];
  const workAssigns: Assignment[] = [...db.list('assignments')];

  const ok = rows.filter((r): r is ImportRow & { startAt: string; competitionId: ID } => (r.action === 'create' || r.action === 'update') && !!r.startAt && !!r.competitionId);
  // chronological for better conflict detection
  ok.sort((a, b) => a.startAt.localeCompare(b.startAt));

  const assignRow = (m: Match, r: ImportRow) => {
    for (const sid of r.staffIds) {
      if (workAssigns.some((a) => a.matchId === m.id && a.staffId === sid && isActiveAssignment(a))) continue;
      const staff = staffById.get(sid);
      if (!staff) continue;
      const res = checkAssignment({ match: m, staff, allMatches: workMatches, assignments: workAssigns, busySlots, confirmations, settings, allStaff: staffList, newsletters, newsletterTasks, newsletterShiftsByStaff: nlShiftsByStaff, shiftMinutes: settings.newsletter?.shiftMinutes, parallelLevel: parallelLevelFor });
      if (res.level === 'blocked') continue;
      const f = conflictFields(res);
      if (f.hasConflict) conflicts++;
      const a = db.insert('assignments', { matchId: m.id, staffId: sid, roleId, status: 'published', ...f }, tag);
      workAssigns.push(a);
      createdAssignmentIds.push(a.id);
      perStaff.set(sid, (perStaff.get(sid) ?? 0) + 1);
    }
  };

  for (const r of ok) {
    const comp = comps.get(r.competitionId);
    const base = {
      competitionId: r.competitionId,
      seasonId: r.seasonId ?? null,
      stageId: r.stageId ?? null,
      homeParticipantId: r.homeId ?? null,
      awayParticipantId: r.awayId ?? null,
      title: r.title,
      startAt: r.startAt,
      durationMin: r.durationMin ?? 120,
      channelIds: r.channelIds,
    };
    if (r.action === 'update' && r.existingMatchId) {
      const before = db.get('matches', r.existingMatchId);
      if (!before) continue;
      const patch: Partial<Match> = { ...base, channelIds: r.raw.channel ? r.channelIds : before.channelIds, note: r.note ?? before.note };
      if (!r.raw.duration) patch.durationMin = before.durationMin;
      const after = db.update('matches', before.id, patch, tag)!;
      const i = workMatches.findIndex((x) => x.id === after.id);
      if (i >= 0) workMatches[i] = after;
      updated++;
      if (before.startAt !== after.startAt) {
        const staffIds = workAssigns.filter((a) => a.matchId === after.id && isActiveAssignment(a)).map((a) => a.staffId);
        notify(staffIds, { type: 'match_changed', title: `Đổi giờ trận: ${after.title}`, link: `/matches?id=${after.id}` });
      }
      assignRow(after, r);
      continue;
    }
    const m = db.insert(
      'matches',
      {
        ...base,
        bufferBeforeMin: 0,
        bufferAfterMin: 0,
        platformIds: comp ? [...comp.defaultPlatformIds] : [],
        requiredStaff: Math.max(1, r.staffIds.length),
        priority: 'normal',
        status: 'scheduled',
        note: r.note ?? '',
        source: 'import',
        sourceFileName: input.fileName,
        importBatchId: batchId,
        createdBy: db.actorId(),
      },
      tag,
    );
    workMatches.push(m);
    createdMatchIds.push(m.id);
    assignRow(m, r);
    if (TASKS_ENABLED && input.generateTasks) {
      const typeIds = templatesFor(m.competitionId, m.stageId)
        .filter((t) => t.isDefaultSelected)
        .map((t) => t.taskTypeId);
      const tasks = db.insertMany('tasks', buildTasks(m, typeIds, r.staffIds[0] ?? null), tag);
      createdTaskIds.push(...tasks.map((t) => t.id));
    }
  }

  for (const [sid, n] of perStaff)
    notify(sid, { type: 'assignment_new', title: `Bạn được phân công ${n} trận (import lịch)`, body: input.fileName, link: `/matches?staff=${sid}&all=1` });

  const skipped = rows.filter((r) => r.action === 'skip').length;
  const errors = rows.filter((r) => r.action === 'error').length;
  const batch = db.insert(
    'importBatches',
    {
      id: batchId,
      fileName: input.fileName,
      source: input.source,
      mapping: input.mapping,
      stats: {
        created: createdMatchIds.length,
        updated,
        skipped: skipped + errors,
        conflicts,
        errors,
        assignments: createdAssignmentIds.length,
        tasks: createdTaskIds.length,
        newParticipants: catalog.participants,
        newStages: catalog.stages,
        newChannels: catalog.channels,
      },
      createdMatchIds,
      createdAssignmentIds,
      createdTaskIds,
      createdBy: db.actorId(),
      revertedAt: null,
    },
    { action: 'import', note: `${createdMatchIds.length} tạo mới, ${updated} cập nhật` },
  );

  return { batch, created: createdMatchIds.length, updated, skipped, errors, conflicts, assignments: createdAssignmentIds.length, tasks: createdTaskIds.length, catalog };
}

export const canUndo = (b: ImportBatch) => !b.revertedAt && Date.now() - new Date(b.createdAt).getTime() < UNDO_WINDOW_MS;

/** Revert a batch: remove created entities, restore updated matches, remove unused catalog entries created by it. */
export async function undoImport(batchId: ID): Promise<{ removedMatches: number; restored: number }> {
  const b = db.get('importBatches', batchId);
  if (!b || b.revertedAt) return { removedMatches: 0, restored: 0 };
  const note = `batch:${batchId}`;
  // server-side query: the in-memory log window only holds the newest 200 rows
  // merge with in-memory logs: just-written rows may not have reached the server yet
  const byId = new Map([...(await fetchActivityLogsByNote(note)), ...db.list('activityLogs').filter((l) => l.note === note)].map((l) => [l.id, l]));
  const logs = [...byId.values()];
  const updates = logs.filter((l) => l.entity === 'matches' && l.action === 'import' && l.before).sort((a, b2) => a.createdAt.localeCompare(b2.createdAt));
  const firstBefore = new Map<ID, Match>();
  for (const l of updates) if (!firstBefore.has(l.entityId)) firstBefore.set(l.entityId, l.before as Match);
  if (firstBefore.size < b.stats.updated)
    throw new Error(`Không thể hoàn tác: thiếu ${b.stats.updated - firstBefore.size} bản ghi trạng thái trước khi import (nhật ký hoạt động không đầy đủ). Chưa có thay đổi nào được thực hiện.`);

  const exists = <C extends 'tasks' | 'assignments' | 'matches'>(c: C, ids: ID[] = []) => ids.filter((id) => db.get(c, id));
  const assignIds = exists('assignments', b.createdAssignmentIds);
  const staffCounts = new Map<ID, number>();
  for (const id of assignIds) {
    const a = db.get('assignments', id)!;
    if (isActiveAssignment(a)) staffCounts.set(a.staffId, (staffCounts.get(a.staffId) ?? 0) + 1);
  }
  const matchIds = exists('matches', b.createdMatchIds);
  // also remove other assignments/tasks attached to created matches (added later)
  const mset = new Set(matchIds);
  const extraAssign = db.list('assignments').filter((a) => mset.has(a.matchId) && !assignIds.includes(a.id)).map((a) => a.id);
  const taskIds = [...new Set([...exists('tasks', b.createdTaskIds), ...db.list('tasks').filter((t) => t.matchId && mset.has(t.matchId)).map((t) => t.id)])];

  db.removeMany('tasks', taskIds, { action: 'revert', note });
  db.removeMany('assignments', [...assignIds, ...extraAssign], { action: 'revert', note });
  db.removeMany('matches', matchIds, { action: 'revert', note });

  // restore updated matches
  let restored = 0;
  for (const [id, before] of firstBefore) {
    if (!db.get('matches', id)) continue;
    const { id: _id, createdAt: _c, ...rest } = before;
    void _id;
    void _c;
    db.update('matches', id, rest, { action: 'revert', note });
    restored++;
  }

  // remove catalog entries created by this batch if unused
  const created = (entity: string) => logs.filter((l) => l.entity === entity && l.action === 'import' && !l.before).map((l) => l.entityId);
  const allMatches = db.list('matches');
  const usedPart = new Set(allMatches.flatMap((m) => [m.homeParticipantId, m.awayParticipantId]));
  const usedStage = new Set(allMatches.map((m) => m.stageId));
  const usedCh = new Set(allMatches.flatMap((m) => m.channelIds));
  db.removeMany('participants', created('participants').filter((id) => db.get('participants', id) && !usedPart.has(id)), { action: 'revert', note });
  db.removeMany('stages', created('stages').filter((id) => db.get('stages', id) && !usedStage.has(id)), { action: 'revert', note });
  db.removeMany('broadcastChannels', created('broadcastChannels').filter((id) => db.get('broadcastChannels', id) && !usedCh.has(id)), { action: 'revert', note });

  for (const [sid, n] of staffCounts)
    notify(sid, { type: 'assignment_removed', title: `Đã hoàn tác import: gỡ ${n} phân công`, body: b.fileName, link: '/my' });

  db.update('importBatches', batchId, { revertedAt: new Date().toISOString() }, { action: 'revert' });
  return { removedMatches: matchIds.length, restored };
}
