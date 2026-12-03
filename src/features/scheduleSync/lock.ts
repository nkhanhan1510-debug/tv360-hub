import { db } from '@/data';
import { readSyncSettings, writeSyncSettings } from './syncState';

/** A "running" marker older than this is considered abandoned (crashed client). */
export const RUNNING_STALE_MS = 3 * 60_000;
const TAB_KEY = 'tv360hub:scheduleSync:tabLock';

export function newRunId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Write the running marker BEFORE fetching, then re-read to confirm we own it. */
export function acquireDbLock(runId: string, nowMs: number): boolean {
  const s = readSyncSettings();
  const heldByOther = !!s.runId && s.runId !== runId && !!s.lastRunAt && nowMs - Date.parse(s.lastRunAt) < RUNNING_STALE_MS;
  if (heldByOther) return false;
  writeSyncSettings({ runId, lastRunAt: new Date(nowMs).toISOString(), lastRunBy: db.actorId() });
  return readSyncSettings().runId === runId;
}

/** Release + record the result. No-op when we no longer own the lock. */
export function releaseDbLock(runId: string, lastResult: string): void {
  if (readSyncSettings().runId !== runId) return;
  writeSyncSettings({ runId: null, lastResult });
}

type LockManagerLike = { request: <T>(name: string, o: { ifAvailable: boolean }, cb: (l: unknown) => Promise<T | null>) => Promise<T | null> };

/** One run at a time per browser (across tabs). Resolves null when another tab is running. */
export async function withTabLock<T>(fn: () => Promise<T>): Promise<T | null> {
  const locks = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks;
  if (locks) return locks.request<T>('tv360-schedule-sync', { ifAvailable: true }, async (l) => (l ? fn() : null));
  const mine = newRunId();
  try {
    const cur = localStorage.getItem(TAB_KEY);
    const ts = cur ? Number(cur.split('|')[1]) : 0;
    if (ts && Date.now() - ts < RUNNING_STALE_MS) return null;
    localStorage.setItem(TAB_KEY, `${mine}|${Date.now()}`);
    if (!localStorage.getItem(TAB_KEY)?.startsWith(mine)) return null;
  } catch {
    return fn();
  }
  try {
    return await fn();
  } finally {
    if (localStorage.getItem(TAB_KEY)?.startsWith(mine)) localStorage.removeItem(TAB_KEY);
  }
}
