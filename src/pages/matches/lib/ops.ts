/**
 * Store-side operations for matches (create/update with side effects, assignments, delete).
 * All writes go through `db`; notifications through `notify`.
 */
import { db } from '@/data';
import { checkAssignment, conflictFields, evaluateOverride, isActiveAssignment, MATCH_PARALLEL_LEVEL, MATCH_UI_RULES, parallelLevelFor, type ConflictResult } from '@/lib/conflicts';
import { TASKS_ENABLED } from '@/lib/features';
import { formatVN } from '@/lib/time';
import { notify } from '@/services/notify';
import type { Assignment, AssignmentStatus, ID, Match, MatchPriority, NewEntity, Task, TaskPriority, TaskTemplate } from '@/types';
import { taskDeadline } from './pure';

export const matchLink = (id: ID) => `/matches?id=${id}`;

/** Default "Phụ trách chính" role id (code 'main', else legacy name, else first active role). */
export function mainRoleId(): ID {
  const roles = db.list('assignmentRoles').filter((r) => r.isActive !== false).sort((a, b) => a.sortOrder - b.sortOrder);
  const byName = (n: string) => roles.find((r) => r.name.trim().toLowerCase() === n);
  return (roles.find((r) => r.code === 'main') ?? byName('phụ trách chính') ?? byName('trực chính') ?? roles[0])?.id ?? '';
}

/** Task templates applicable to a competition (+ stage). Stage-specific templates override generic ones of same type. */
export function templatesFor(competitionId: ID | null | undefined, stageId?: ID | null): TaskTemplate[] {
  if (!competitionId) return [];
  const all = db.list('taskTemplates').filter((t) => t.competitionId === competitionId && (!t.stageId || t.stageId === stageId));
  const byType = new Map<ID, TaskTemplate>();
  for (const t of all.sort((a, b) => Number(!!a.stageId) - Number(!!b.stageId))) byType.set(t.taskTypeId, t);
  return [...byType.values()].sort((a, b) => a.sortOrder - b.sortOrder);
}

const PRIO: Record<MatchPriority, TaskPriority> = { normal: 'normal', high: 'high', big: 'urgent' };

/** Build task payloads for a match from task type ids. */
export function buildTasks(match: Match, taskTypeIds: ID[], assigneeId: ID | null = null): NewEntity<'tasks'>[] {
  const types = new Map(db.list('taskTypes').map((t) => [t.id, t]));
  return taskTypeIds
    .map((id) => types.get(id))
    .filter((t): t is NonNullable<typeof t> => !!t)
    .map((tt) => ({
      matchId: match.id,
      competitionId: match.competitionId,
      taskTypeId: tt.id,
      title: `${tt.name} – ${match.title}`,
      assigneeId,
      deadlineAt: taskDeadline(match, tt),
      priority: PRIO[match.priority] ?? 'normal',
      status: 'todo',
      note: '',
      assetUrl: '',
      checklist: [],
    }));
}

export function generateTasks(match: Match, taskTypeIds: ID[], assigneeId: ID | null = null, action?: string): Task[] {
  return db.insertMany('tasks', buildTasks(match, taskTypeIds, assigneeId), action ? { action } : undefined);
}

/** Save-path wrapper: creates no tasks while the tasks feature is disabled. */
export function generateTasksForNewMatch(match: Match, taskTypeIds: ID[], assigneeId: ID | null = null): Task[] {
  return TASKS_ENABLED ? generateTasks(match, taskTypeIds, assigneeId) : [];
}

/** Run checkAssignment for a (prospective) assignment of staffId on match. */
export function checkFor(match: Match, staffId: ID, excludeAssignmentId?: ID, extraAssignments: Assignment[] = [], roleId?: ID): ConflictResult | null {
  const staff = db.get('staff', staffId);
  if (!staff) return null;
  const allMatches = db.list('matches').map((m) => (m.id === match.id ? match : m));
  if (!allMatches.some((m) => m.id === match.id)) allMatches.push(match);
  const settings = db.settings();
  const res = checkAssignment({
    match,
    staff,
    allMatches,
    assignments: [...db.list('assignments'), ...extraAssignments],
    busySlots: db.list('busySlots'),
    confirmations: db.list('availabilityConfirmations'),
    settings,
    excludeAssignmentId,
    roleId,
    allStaff: db.list('staff'),
    rules: MATCH_UI_RULES,
    compactMessages: true,
    newsletters: db.list('newsletters'),
    newsletterTasks: db.list('newsletterTasks'),
    shiftMinutes: settings.newsletter?.shiftMinutes,
    parallelLevel: parallelLevelFor,
  });
  return res;
}

export { MATCH_PARALLEL_LEVEL, parallelLevelFor };

export const activeAssignmentsOf = (matchId: ID) => db.list('assignments').filter((a) => a.matchId === matchId && isActiveAssignment(a));

/**
 * Re-check all active assignments of a match (after time/duration change), update conflict fields
 * and notify assigned staff. Returns number of assignments now in conflict.
 */
export function recheckMatchAssignments(match: Match, change?: { title: string; body?: string }): number {
  let conflicts = 0;
  const list = activeAssignmentsOf(match.id);
  for (const a of list) {
    const r = checkFor(match, a.staffId, a.id, [], a.roleId);
    if (!r) continue;
    const keepOverride = a.overrideReason && a.overriddenBy ? { reason: a.overrideReason, by: a.overriddenBy } : undefined;
    const f = conflictFields(r, keepOverride);
    db.update('assignments', a.id, f, { note: 'Kiểm tra lại xung đột sau khi đổi giờ trận' });
    if (f.hasConflict) conflicts++;
    if (f.hasConflict)
      notify(a.staffId, {
        type: 'conflict',
        title: `Xung đột lịch: ${match.title}`,
        body: r.issues.filter((i) => i.level === 'error' || i.level === 'blocked').map((i) => i.message).join('; '),
        link: matchLink(match.id),
      });
  }
  if (change && list.length)
    notify(
      list.map((a) => a.staffId),
      { type: 'match_changed', title: change.title, body: change.body, link: matchLink(match.id) },
    );
  return conflicts;
}

export interface AssignOutcome {
  ok: boolean;
  result: ConflictResult | null;
  assignment?: Assignment;
  message?: string;
  requiresOverride?: boolean;
}

/**
 * Assign staff to a match with conflict check. `error` level requires overrideReason (and override permission).
 */
export function assignStaff(
  match: Match,
  staffId: ID,
  opts: { roleId?: ID; status?: AssignmentStatus; overrideReason?: string; canOverride?: boolean; silent?: boolean } = {},
): AssignOutcome {
  const roleId = opts.roleId ?? mainRoleId();
  const result = checkFor(match, staffId, undefined, [], roleId);
  if (!result) return { ok: false, result, message: 'Không tìm thấy nhân sự' };
  const dec = evaluateOverride(result, opts.overrideReason, opts.canOverride ?? true);
  if (!dec.allowed) return { ok: false, result, message: dec.message, requiresOverride: dec.requiresOverride };
  const by = db.actorId();
  const fields = conflictFields(result, dec.requiresOverride && by ? { reason: opts.overrideReason!, by } : undefined);
  const status = opts.status ?? 'published';
  const assignment = db.insert(
    'assignments',
    { matchId: match.id, staffId, roleId, status, ...fields },
    dec.requiresOverride ? { action: 'override', note: opts.overrideReason } : undefined,
  );
  if (!opts.silent && status === 'published')
    notify(staffId, {
      type: 'assignment_new',
      title: `Bạn được phân công: ${match.title}`,
      body: formatVN(match.startAt, "HH:mm 'ngày' dd/MM/yyyy"),
      link: matchLink(match.id),
    });
  return { ok: true, result, assignment };
}

/** Remove (cancel) an assignment and notify. */
export function unassign(a: Assignment) {
  const match = db.get('matches', a.matchId);
  db.update('assignments', a.id, { status: 'cancelled' });
  if (a.status === 'published' && match)
    notify(a.staffId, { type: 'assignment_removed', title: `Bạn được gỡ khỏi trận: ${match.title}`, link: matchLink(match.id) });
}

/** Delete matches with their assignments and tasks; notify assigned staff. */
export function deleteMatches(ids: ID[]) {
  const set = new Set(ids);
  const matches = db.list('matches').filter((m) => set.has(m.id));
  const assigns = db.list('assignments').filter((a) => set.has(a.matchId));
  for (const m of matches) {
    const staffIds = assigns.filter((a) => a.matchId === m.id && a.status === 'published').map((a) => a.staffId);
    if (staffIds.length) notify(staffIds, { type: 'match_cancelled', title: `Trận đã bị xóa khỏi lịch: ${m.title}`, body: formatVN(m.startAt) });
  }
  db.removeMany('assignments', assigns.map((a) => a.id));
  db.removeMany('tasks', db.list('tasks').filter((t) => t.matchId && set.has(t.matchId)).map((t) => t.id));
  db.removeMany('matches', ids);
}

/** Update a match; handles time-change recheck + status notifications. Returns updated match. */
export function updateMatch(id: ID, patch: Partial<Match>, opts?: { note?: string }): { match?: Match; conflicts: number } {
  const before = db.get('matches', id);
  if (!before) return { conflicts: 0 };
  const after = db.update('matches', id, patch, opts);
  if (!after) return { conflicts: 0 };
  let conflicts = 0;
  const timeChanged =
    before.startAt !== after.startAt ||
    before.durationMin !== after.durationMin ||
    before.bufferBeforeMin !== after.bufferBeforeMin ||
    before.bufferAfterMin !== after.bufferAfterMin;
  if (timeChanged) {
    conflicts = recheckMatchAssignments(after, {
      title: `Đổi giờ trận: ${after.title}`,
      body: `${formatVN(before.startAt)} → ${formatVN(after.startAt)} (${after.durationMin} phút)`,
    });
    // shift task deadlines that are still open
    const types = new Map(db.list('taskTypes').map((t) => [t.id, t]));
    for (const t of db.list('tasks').filter((x) => x.matchId === id && x.status !== 'done' && x.status !== 'skipped')) {
      const tt = t.taskTypeId ? types.get(t.taskTypeId) : undefined;
      if (tt) db.update('tasks', t.id, { deadlineAt: taskDeadline(after, tt) }, { log: false });
    }
  }
  if (before.status !== after.status && (after.status === 'postponed' || after.status === 'cancelled')) {
    const staffIds = activeAssignmentsOf(id).map((a) => a.staffId);
    notify(staffIds, {
      type: after.status === 'postponed' ? 'match_postponed' : 'match_cancelled',
      title: `${after.status === 'postponed' ? 'Hoãn' : 'Hủy'} trận: ${after.title}`,
      link: matchLink(id),
    });
  }
  return { match: after, conflicts };
}
