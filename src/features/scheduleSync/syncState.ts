import { db } from '@/data';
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

export function writeSyncSettings(patch: Partial<SyncSettings>): void {
  db.updateSettings({ scheduleSync: { ...readSyncSettings(), ...patch } });
}
