/**
 * Task domain helpers (Phase 5.1). Pure-ish functions operating on `db` — safe to call from other pages.
 */
import { db } from '@/data';
import { notify } from '@/services/notify';
import { matchEnd } from '@/lib/time';
import { isActiveAssignment } from '@/lib/conflicts';
import type { ID, Match, MatchPriority, PublishingRecord, Task, TaskPriority, TaskStatus, TaskType } from '@/types';

/** Statuses considered "closed" (not open work). */
export const CLOSED_TASK_STATUSES: TaskStatus[] = ['done', 'skipped'];
export const TASK_STATUS_ORDER: TaskStatus[] = ['todo', 'in_progress', 'review', 'needs_fix', 'done', 'skipped'];
export const TASK_PRIORITY_ORDER: TaskPriority[] = ['urgent', 'high', 'normal', 'low'];

export const isTaskOpen = (t: Pick<Task, 'status'>) => !CLOSED_TASK_STATUSES.includes(t.status);

/** Overdue = deadline passed and not done/skipped. */
export function isTaskOverdue(t: Pick<Task, 'status' | 'deadlineAt'>, now: number = Date.now()): boolean {
  return !!t.deadlineAt && isTaskOpen(t) && new Date(t.deadlineAt).getTime() < now;
}

/** Deadline computed from task type anchor/offset relative to match start/end. */
export function computeDeadline(match: Match | null | undefined, type: TaskType | null | undefined): string | null {
  if (!match || !type) return null;
  const anchor = type.deadlineAnchor === 'end' ? new Date(matchEnd(match)) : new Date(match.startAt);
  return new Date(anchor.getTime() + (type.deadlineOffsetMin || 0) * 60_000).toISOString();
}

/** Human readable offset, e.g. "60 phút trước giờ bắt đầu". */
export function deadlineRuleLabel(type: TaskType | null | undefined): string {
  if (!type) return '';
  const off = type.deadlineOffsetMin || 0;
  const anchor = type.deadlineAnchor === 'end' ? 'kết thúc' : 'bắt đầu';
  if (off === 0) return `Đúng giờ ${anchor}`;
  return `${Math.abs(off)} phút ${off < 0 ? 'trước' : 'sau'} giờ ${anchor}`;
}

/** Staff id of the match's "Trực chính" (main duty) assignee, falling back to the first active assignment. */
export function primaryAssigneeId(matchId: ID | null | undefined): ID | null {
  if (!matchId) return null;
  const list = db.list('assignments').filter((a) => a.matchId === matchId && isActiveAssignment(a));
  if (!list.length) return null;
  const roles = db.list('assignmentRoles');
  const main =
    roles.find((r) => r.name.trim().toLowerCase() === 'trực chính') ?? [...roles].sort((a, b) => a.sortOrder - b.sortOrder)[0];
  const hit = (main && list.find((a) => a.roleId === main.id)) ?? list[0];
  return hit.staffId;
}

export function priorityFromMatch(p: MatchPriority | undefined): TaskPriority {
  return p === 'big' || p === 'high' ? 'high' : 'normal';
}

/** Task types suggested for a match by its competition's templates (stage-specific templates included), sorted. */
export function templateTypesForMatch(match: Match): { taskTypeId: ID; isDefaultSelected: boolean }[] {
  const seen = new Set<ID>();
  return db
    .list('taskTemplates')
    .filter((t) => t.competitionId === match.competitionId && (!t.stageId || t.stageId === match.stageId))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter((t) => (seen.has(t.taskTypeId) ? false : (seen.add(t.taskTypeId), true)))
    .map((t) => ({ taskTypeId: t.taskTypeId, isDefaultSelected: t.isDefaultSelected }));
}

/**
 * Create tasks for a match from the given task types. Types that already have a task on the match are skipped
 * unless `allowDuplicates`. Assignee defaults to the match's main duty staff. Returns created tasks.
 */
export function generateTasksForMatch(
  matchId: ID,
  taskTypeIds: ID[],
  opts: { assigneeId?: ID | null; allowDuplicates?: boolean; notifyAssignee?: boolean } = {},
): Task[] {
  const match = db.get('matches', matchId);
  if (!match) return [];
  const existing = new Set(db.list('tasks').filter((t) => t.matchId === matchId).map((t) => t.taskTypeId));
  const assigneeId = opts.assigneeId !== undefined ? opts.assigneeId : primaryAssigneeId(matchId);
  const rows = taskTypeIds
    .filter((id) => opts.allowDuplicates || !existing.has(id))
    .map((id) => db.get('taskTypes', id))
    .filter((t): t is TaskType => !!t)
    .map((type) => ({
      matchId,
      competitionId: match.competitionId,
      taskTypeId: type.id,
      title: type.name,
      assigneeId: assigneeId ?? null,
      deadlineAt: computeDeadline(match, type),
      priority: priorityFromMatch(match.priority),
      status: 'todo' as TaskStatus,
      note: '',
      assetUrl: '',
      checklist: [],
    }));
  const created = db.insertMany('tasks', rows, { action: 'generate', note: `Sinh đầu việc cho trận ${match.title}` });
  if (created.length && assigneeId && opts.notifyAssignee !== false && assigneeId !== db.actorId()) {
    notify(assigneeId, {
      type: 'system',
      title: `Bạn được giao ${created.length} đầu việc mới`,
      body: `${match.title}: ${created.map((t) => t.title).join(', ')}`,
      link: `/tasks?matchId=${matchId}&assignee=me`,
    });
  }
  return created;
}

/**
 * Move all OPEN (not done/skipped) tasks of a match from one staff to another.
 * Used when the main duty person of a match changes. Returns number of tasks moved.
 */
export function reassignOpenTasks(matchId: ID, fromStaffId: ID, toStaffId: ID): number {
  if (!matchId || !fromStaffId || !toStaffId || fromStaffId === toStaffId) return 0;
  const ids = db
    .list('tasks')
    .filter((t) => t.matchId === matchId && t.assigneeId === fromStaffId && isTaskOpen(t))
    .map((t) => t.id);
  if (!ids.length) return 0;
  db.updateMany('tasks', ids, { assigneeId: toStaffId }, { action: 'reassign', note: 'Chuyển đầu việc chưa xong sang người trực mới' });
  const match = db.get('matches', matchId);
  notify(toStaffId, {
    type: 'system',
    title: `Bạn nhận ${ids.length} đầu việc được chuyển giao`,
    body: match?.title,
    link: `/tasks?matchId=${matchId}&assignee=me`,
  });
  notify(fromStaffId, {
    type: 'system',
    title: `${ids.length} đầu việc đã được chuyển cho người khác`,
    body: match?.title,
    link: `/tasks?matchId=${matchId}&assignee=all`,
  });
  return ids.length;
}

/** Default platforms to suggest publishing records for when a task is done. */
export function defaultPublishPlatformIds(task: Task): ID[] {
  const match = db.get('matches', task.matchId);
  const comp = db.get('competitions', task.competitionId ?? match?.competitionId);
  const active = new Set(db.list('socialPlatforms').filter((p) => p.isActive).map((p) => p.id));
  const fromComp = (comp?.defaultPlatformIds ?? []).filter((id) => active.has(id));
  if (fromComp.length) return fromComp;
  return (match?.platformIds ?? []).filter((id) => active.has(id));
}

/** Create one PublishingRecord per platform for a task. */
export function createPublishingForTask(
  task: Task,
  platformIds: ID[],
  extra: { title?: string; scheduledAt?: string | null; ownerId?: ID | null; contentType?: string } = {},
): PublishingRecord[] {
  const match = db.get('matches', task.matchId);
  const type = db.get('taskTypes', task.taskTypeId);
  const platforms = new Map(db.list('socialPlatforms').map((p) => [p.id, p]));
  const title = extra.title ?? (match ? `${task.title} · ${match.title}` : task.title);
  return db.insertMany(
    'publishingRecords',
    platformIds.map((pid) => ({
      matchId: task.matchId ?? null,
      taskId: task.id,
      title,
      contentType: extra.contentType ?? type?.name ?? '',
      platformId: pid,
      pageName: platforms.get(pid)?.name ?? '',
      ownerId: extra.ownerId !== undefined ? extra.ownerId : (task.assigneeId ?? null),
      scheduledAt: extra.scheduledAt ?? null,
      publishedAt: null,
      status: extra.scheduledAt ? ('scheduled' as const) : ('unscheduled' as const),
      postUrl: '',
      note: '',
    })),
  );
}
