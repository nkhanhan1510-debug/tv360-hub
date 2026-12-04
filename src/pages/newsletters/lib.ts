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
      const t = db.list('newsletterTasks').find((x) => x.newsletterId === newsletterId && x.kind === kind);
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

/** Number of the 4 roles with a person assigned. */
export function assignedCount(tasks: readonly NewsletterTask[] | undefined): number {
  return NEWSLETTER_TASK_KINDS.filter((k) => tasks?.some((t) => t.kind === k && t.staffId)).length;
}
