import { useEffect, useState } from 'react';
import type { ID, NotificationType } from '@/types';

/**
 * Per-user notification preferences (no NotificationPreference collection exists in the schema),
 * stored in localStorage keyed by staff id.
 */
export interface NotificationPrefs {
  inApp: Partial<Record<NotificationType, boolean>>;
  browser: Partial<Record<NotificationType, boolean>>;
}

export const NOTIFICATION_TYPE_LABEL: Record<NotificationType, string> = {
  assignment_new: 'Được phân công mới',
  assignment_removed: 'Bị gỡ phân công',
  assignment_changed: 'Đổi trận / đổi phân công',
  schedule_published: 'Lịch tuần được công bố',
  match_changed: 'Trận đổi giờ / thông tin',
  match_postponed: 'Trận bị hoãn',
  match_cancelled: 'Trận bị hủy',
  conflict: 'Xung đột lịch',
  swap_request: 'Yêu cầu đổi ca',
  task_due: 'Đầu việc sắp đến hạn',
  task_overdue: 'Đầu việc quá hạn',
  busy_reminder: 'Nhắc đăng ký / xác nhận lịch bận',
  shift_reminder: 'Ca sắp bắt đầu',
  daily_summary: 'Tóm tắt ca trực hằng ngày',
  late_busy: 'Đăng ký bận muộn',
  system: 'Hệ thống',
};

export const NOTIFICATION_TYPES = Object.keys(NOTIFICATION_TYPE_LABEL) as NotificationType[];

const KEY = (staffId: ID) => `tv360hub:notifPrefs:${staffId}`;
const listeners = new Set<() => void>();

export function getPrefs(staffId: ID | null | undefined): NotificationPrefs {
  if (!staffId || typeof localStorage === 'undefined') return { inApp: {}, browser: {} };
  try {
    const raw = localStorage.getItem(KEY(staffId));
    const p = raw ? (JSON.parse(raw) as Partial<NotificationPrefs>) : {};
    return { inApp: p.inApp ?? {}, browser: p.browser ?? {} };
  } catch {
    return { inApp: {}, browser: {} };
  }
}

export function setPrefs(staffId: ID, prefs: NotificationPrefs) {
  localStorage.setItem(KEY(staffId), JSON.stringify(prefs));
  listeners.forEach((l) => l());
}

/** Default: everything on. */
export const isInAppEnabled = (staffId: ID, type: NotificationType) => getPrefs(staffId).inApp[type] !== false;
export const isBrowserEnabled = (staffId: ID, type: NotificationType) => getPrefs(staffId).browser[type] !== false;

export function usePrefs(staffId: ID | null | undefined): [NotificationPrefs, (p: NotificationPrefs) => void] {
  const [prefs, set] = useState(() => getPrefs(staffId));
  useEffect(() => {
    set(getPrefs(staffId));
    const l = () => set(getPrefs(staffId));
    listeners.add(l);
    const onStorage = (e: StorageEvent) => e.key === (staffId ? KEY(staffId) : '') && l();
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(l);
      window.removeEventListener('storage', onStorage);
    };
  }, [staffId]);
  return [prefs, (p) => staffId && setPrefs(staffId, p)];
}

// ---------- browser Notification API ----------
export const browserNotifSupported = () => typeof window !== 'undefined' && 'Notification' in window;
export const browserPermission = (): NotificationPermission | 'unsupported' =>
  browserNotifSupported() ? Notification.permission : 'unsupported';
export async function requestBrowserPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!browserNotifSupported()) return 'unsupported';
  return Notification.requestPermission();
}
