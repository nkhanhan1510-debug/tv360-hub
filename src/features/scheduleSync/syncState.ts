import { db } from '@/data';
import { SETTINGS_ID } from '@/data/store';
import { sameJson } from '@/lib/sameJson';
import type { ScheduleSyncState } from '@/types';

/** app_settings.scheduleSync (jsonb) with the extra fields owned by this feature. */
export interface SyncSettings extends ScheduleSyncState {
  /** id of the run currently holding the db lock (null = idle) */
  runId?: string | null;
  /** syncKeys of matches deleted on the web; never recreated by sync */
  ignoredKeys?: string[];
}

export function readSyncSettings(): SyncSettings {
  return { lastRunAt: null, lastRunBy: null, lastResult: null, ...(db.settings().scheduleSync ?? {}) };
}

/** Writes only when something changes; never produces an activity log. */
export function writeSyncSettings(patch: Partial<SyncSettings>): void {
  const cur = readSyncSettings();
  if (Object.keys(patch).every((k) => sameJson(cur[k as keyof SyncSettings], patch[k as keyof SyncSettings]))) return;
  const next = { scheduleSync: { ...cur, ...patch } };
  if (db.get('appSettings', SETTINGS_ID)) db.update('appSettings', SETTINGS_ID, next, { log: false });
  else db.updateSettings(next);
}
