import { db } from '@/data/store';
import type { ID, Notification, NotificationType } from '@/types';

export interface NotifyPayload {
  type: NotificationType;
  title: string;
  body?: string;
  /** in-app route, e.g. '/matches?id=...' */
  link?: string;
}

/** Create in-app notifications for each recipient (deduped, falsy ids ignored). Returns created records. */
export function notify(recipientIds: (ID | null | undefined)[] | ID, payload: NotifyPayload): Notification[] {
  const ids = [...new Set((Array.isArray(recipientIds) ? recipientIds : [recipientIds]).filter((x): x is ID => !!x))];
  return db.insertMany(
    'notifications',
    ids.map((recipientId) => ({ recipientId, isRead: false, ...payload })),
  );
}

/** Staff ids of all active admins/managers (for "báo Manager" events). */
export function managerIds(): ID[] {
  return db
    .list('staff')
    .filter((s) => s.status === 'active' && (s.systemRole === 'admin' || s.systemRole === 'manager'))
    .map((s) => s.id);
}
