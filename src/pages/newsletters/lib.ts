import { db } from '@/data';
import { isSupabaseMode } from '@/data/supabaseClient';
import { recheckStaffAssignments } from '../board/assignmentActions';
import { ensureDays, NEWSLETTER_TASK_KINDS } from '@/features/newsletters';
import type { Newsletter, NewsletterClip, NewsletterTask, NewsletterTaskKind, SystemRole } from '@/types';
import type { LinkSlotDef } from '../matches/components/LinksPanel';

export const TASK_LABEL: Record<NewsletterTaskKind, string> = {
  script: 'Viết',
  voice: 'Đọc',
  edit_h: 'Dựng bản ngang',
  edit_v: 'Dựng bản dọc',
};

export const NEWSLETTER_LINK_SLOTS: readonly LinkSlotDef[] = [
  { slot: 'youtube', label: 'Link ngang - YouTube', expected: 'youtube' },
  { slot: 'facebook', label: 'Link ngang - Facebook', expected: 'facebook' },
];

export const CLIP_LINK_SLOTS: readonly LinkSlotDef[] = [
  { slot: 'tiktok', label: 'TikTok', expected: 'tiktok' },
  { slot: 'facebook', label: 'Facebook', expected: 'facebook' },
  { slot: 'youtube', label: 'YouTube', expected: 'youtube' },
];

// ---- Permission defaults (open questions in spec; change here only) ----
/** Roles that can edit work items / clips / links. */
export const canEditNewsletters = (role: SystemRole | null | undefined): boolean => !!role && role !== 'viewer';

/** Who may toggle "Đã public": manager/admin, or any staff assigned to this newsletter's tasks. */
export function canPublishNewsletter(
  role: SystemRole | null | undefined,
  staffId: string | undefined,
  newsletterId: string,
  tasks: NewsletterTask[],
): boolean {
  if (!role || role === 'viewer') return false;
  if (role === 'admin' || role === 'manager') return true;
  return !!staffId && tasks.some((t) => t.newsletterId === newsletterId && t.staffId === staffId);
}

export const byTime = (a: Newsletter, b: Newsletter) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
export const byOrder = (a: NewsletterClip, b: NewsletterClip) => a.order - b.order;

export const STAFF_NONE_LABEL = '— Chưa phân công —';

/**
 * Write staffId (null = unassigned) for one role of a newsletter. A staff change clears doneAt/doneBy
 * (the new person has not done it). Returns true when something changed (or is pending in Supabase mode).
 * Supabase mode never inserts task rows from the client: a missing row triggers ensureDays + one retry.
 */
/** Newsletter staff changed → refresh saved match-conflict details of old/new staff (recheck skips unchanged rows). */
function recheckAffected(...ids: (string | null | undefined)[]): void {
  for (const id of new Set(ids)) if (id) recheckStaffAssignments(id);
}

export function setTaskStaff(newsletterId: string, kind: NewsletterTaskKind, staffId: string | null, existing?: NewsletterTask): boolean {
  if (existing) {
    if ((existing.staffId ?? null) === staffId) return false;
    db.update('newsletterTasks', existing.id, { staffId, doneAt: null, doneBy: null });
    recheckAffected(existing.staffId, staffId);
    return true;
  }
  if (isSupabaseMode) {
    const date = db.list('newsletters').find((n) => n.id === newsletterId)?.date;
    if (!date || staffId === null) return false;
    void ensureDays([date], true).then(() => {
      const t = primaryTask(db.list('newsletterTasks').filter((x) => x.newsletterId === newsletterId), kind);
      if (t && (t.staffId ?? null) !== staffId) {
        const prev = t.staffId;
        db.update('newsletterTasks', t.id, { staffId, doneAt: null, doneBy: null });
        recheckAffected(prev, staffId);
      }
    });
    return true;
  }
  if (staffId === null) return false;
  db.insert('newsletterTasks', { newsletterId, kind, staffId, doneAt: null, doneBy: null });
  recheckAffected(null, staffId);
  return true;
}

/** Max people per newsletter role (primary + extras). */
export const MAX_STAFF_PER_TASK = 3;

const seqOf = (t: NewsletterTask) => t.seq ?? 0;

/** Rows of one role, primary first. */
export function tasksOfKind(tasks: readonly NewsletterTask[] | undefined, kind: NewsletterTaskKind): NewsletterTask[] {
  return (tasks ?? []).filter((t) => t.kind === kind).sort((a, b) => seqOf(a) - seqOf(b));
}

/** The primary row (seq 0) of a role. */
export const primaryTask = (tasks: readonly NewsletterTask[] | undefined, kind: NewsletterTaskKind): NewsletterTask | undefined =>
  tasksOfKind(tasks, kind).find((t) => seqOf(t) === 0);

/** Extra rows (seq 1..2) of a role. */
export const extraTasks = (tasks: readonly NewsletterTask[] | undefined, kind: NewsletterTaskKind): NewsletterTask[] =>
  tasksOfKind(tasks, kind).filter((t) => seqOf(t) > 0);

/** Add one more person to a role (uses the first free seq 1..2). Returns false if full or already in the role. */
export function addTaskStaff(newsletterId: string, kind: NewsletterTaskKind, staffId: string, tasksOfNewsletter: readonly NewsletterTask[] | undefined): boolean {
  const rows = tasksOfKind(tasksOfNewsletter, kind);
  if (rows.some((t) => t.staffId === staffId)) return false;
  const used = new Set(rows.map(seqOf));
  const seq = [1, 2].find((s) => !used.has(s));
  if (seq === undefined) return false;
  db.insert('newsletterTasks', { newsletterId, kind, seq, staffId, doneAt: null, doneBy: null });
  recheckAffected(staffId);
  return true;
}

/** Remove an extra person (seq > 0) from a role. The primary row is never deleted (set it to null instead). */
export function removeExtraTask(task: NewsletterTask): boolean {
  if (seqOf(task) === 0) return false;
  db.remove('newsletterTasks', task.id);
  recheckAffected(task.staffId);
  return true;
}

/**
 * Tick/untick one person in a role. Ticking fills the primary row first, then extras (max 3).
 * Unticking the primary person promotes the first extra person to primary.
 */
export function setRoleStaff(newsletterId: string, kind: NewsletterTaskKind, staffId: string, on: boolean, tasksOfNewsletter: readonly NewsletterTask[] | undefined): boolean {
  const rows = tasksOfKind(tasksOfNewsletter, kind);
  const primary = rows.find((t) => seqOf(t) === 0);
  const row = rows.find((t) => t.staffId === staffId);
  if (on) {
    if (row) return false;
    if (!primary?.staffId) return setTaskStaff(newsletterId, kind, staffId, primary);
    return addTaskStaff(newsletterId, kind, staffId, tasksOfNewsletter);
  }
  if (!row) return false;
  if (seqOf(row) > 0) return removeExtraTask(row);
  const next = rows.find((t) => seqOf(t) > 0 && t.staffId);
  if (next?.staffId) {
    setTaskStaff(newsletterId, kind, next.staffId, primary);
    removeExtraTask(next);
    return true;
  }
  return setTaskStaff(newsletterId, kind, null, primary);
}

/** Number of the 4 roles with a person assigned. */
export function assignedCount(tasks: readonly NewsletterTask[] | undefined): number {
  return NEWSLETTER_TASK_KINDS.filter((k) => tasks?.some((t) => t.kind === k && t.staffId)).length;
}
