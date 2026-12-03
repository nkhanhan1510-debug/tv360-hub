import { useEffect, useRef } from 'react';
import { db, isSupabaseMode, useCollection, useDbStore } from '@/data';
import { notify } from '@/services/notify';
import type { ID } from '@/types';
import { computeDueReminders, type DueReminder } from './computeDueReminders';
import { browserPermission, isBrowserEnabled, isInAppEnabled } from './prefs';

const SENT_KEY = 'tv360hub:reminders:sent';
const SENT_TTL_MS = 14 * 24 * 3_600_000;
const TICK_MS = 60_000;

function loadSent(): Map<string, number> {
  try {
    const raw = localStorage.getItem(SENT_KEY);
    const obj = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const now = Date.now();
    return new Map(Object.entries(obj).filter(([, ts]) => now - ts < SENT_TTL_MS));
  } catch {
    return new Map();
  }
}

function saveSent(m: Map<string, number>) {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(Object.fromEntries(m)));
  } catch {
    /* ignore quota errors */
  }
}

/** Forget which reminders were sent (e.g. after resetting demo data). */
export function clearSentReminders() {
  localStorage.removeItem(SENT_KEY);
}

/** Show a native browser notification (if permitted). */
export function showBrowserNotification(title: string, body?: string, link?: string) {
  if (browserPermission() !== 'granted') return;
  try {
    const n = new Notification(title, { body, tag: link ? `${title}|${link}` : title, icon: '/favicon.svg' });
    n.onclick = () => {
      window.focus();
      if (link) window.location.assign(link);
      n.close();
    };
  } catch {
    /* some browsers require service worker notifications */
  }
}

/** Run one reminder pass. Exported for manual trigger (Settings → "Chạy nhắc lịch ngay"). Returns created reminders. */
export function runReminderPass(currentStaffId: ID | null, now = new Date()): DueReminder[] {
  if (!useDbStore.getState().ready) return [];
  const sent = loadSent();
  const due = computeDueReminders(
    now,
    {
      staff: db.list('staff'),
      matches: db.list('matches'),
      assignments: db.list('assignments'),
      competitions: db.list('competitions'),
      competitionLinks: db.list('competitionLinks'),
      tasks: db.list('tasks'),
      availabilityConfirmations: db.list('availabilityConfirmations'),
      notifications: db.list('notifications'),
    },
    db.settings(),
    new Set(sent.keys()),
    {
      // Supabase: each client only generates its own reminders (server Edge Function covers everyone).
      // Local demo: one browser represents the whole team → generate for all staff.
      recipientIds: isSupabaseMode ? (currentStaffId ? [currentStaffId] : []) : undefined,
      isEnabled: isInAppEnabled,
    },
  );
  const ts = Date.now();
  for (const r of due) {
    notify(r.recipientId, { type: r.type, title: r.title, body: r.body, link: r.link });
    sent.set(r.key, ts);
  }
  if (due.length) saveSent(sent);
  return due;
}

/**
 * Mount ONCE at app level (inside AuthProvider, after login).
 * Every minute: daily summary, shift-starting-soon, Saturday busy confirmation, task due/overdue.
 * Also shows browser notifications for new in-app notifications of the current user (if permitted & enabled).
 */
export function useReminders(currentStaffId: ID | null | undefined) {
  const ready = useDbStore((s) => s.ready);
  const staffId = currentStaffId ?? null;

  useEffect(() => {
    if (!ready || !staffId) return;
    const tick = () => {
      try {
        runReminderPass(staffId);
      } catch (e) {
        console.error('[reminders] pass failed', e);
      }
    };
    // small delay so initial sync settles
    const first = setTimeout(tick, 1500);
    const iv = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
    };
  }, [ready, staffId]);

  // browser notifications for newly arriving notifications of the current user
  const notifications = useCollection('notifications');
  const seen = useRef<{ staffId: ID; ids: Set<ID> } | null>(null);
  useEffect(() => {
    if (!ready || !staffId) return;
    const mine = notifications.filter((n) => n.recipientId === staffId);
    if (!seen.current || seen.current.staffId !== staffId) {
      seen.current = { staffId, ids: new Set(mine.map((n) => n.id)) };
      return;
    }
    for (const n of mine) {
      if (seen.current.ids.has(n.id)) continue;
      seen.current.ids.add(n.id);
      if (!n.isRead && isBrowserEnabled(staffId, n.type)) showBrowserNotification(n.title, n.body, n.link);
    }
  }, [notifications, ready, staffId]);
}
