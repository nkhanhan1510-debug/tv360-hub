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
