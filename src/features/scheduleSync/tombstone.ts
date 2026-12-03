import { readSyncSettings, writeSyncSettings } from './syncState';

const MAX_IGNORED = 5000;

/** Deletion in src/data is HARD (db.remove). Call this when deleting a sheet match so sync does not recreate it. */
export function ignoreSyncKey(key: string | null | undefined): void {
  if (!key) return;
  const cur = readSyncSettings().ignoredKeys ?? [];
  if (cur.includes(key)) return;
  writeSyncSettings({ ignoredKeys: [...cur, key].slice(-MAX_IGNORED) });
}

export const getIgnoredKeys = (): string[] => readSyncSettings().ignoredKeys ?? [];
