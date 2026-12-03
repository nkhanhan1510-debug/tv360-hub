import type { BadgeVariant } from '@/components/ui';
import type { NotificationType } from '@/types';

export function notifTone(t: NotificationType): BadgeVariant {
  switch (t) {
    case 'assignment_new':
    case 'schedule_published':
      return 'primary';
    case 'assignment_removed':
    case 'match_cancelled':
    case 'conflict':
    case 'task_overdue':
      return 'danger';
    case 'match_postponed':
    case 'match_changed':
    case 'task_due':
    case 'late_busy':
    case 'busy_reminder':
      return 'warning';
    case 'shift_reminder':
    case 'daily_summary':
    case 'swap_request':
    case 'assignment_changed':
      return 'info';
    default:
      return 'default';
  }
}
