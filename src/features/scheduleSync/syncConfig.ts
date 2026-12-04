export const SYNC_INTERVAL_MS = 5 * 60_000;

/**
 * Tabs whose title matches this (accent-stripped, lowercased) are never synced ("Kế hoạch ..." planning tabs).
 * Other tabs are synced when they are visible (not hidden) and have a detectable header row.
 */
export const SYNC_TAB_EXCLUDE_PATTERN = /^ke hoach/i;

export interface SyncConfig {
  sheetId?: string;
  apiKey?: string;
}

export const readSyncConfig = (): SyncConfig => ({
  sheetId: import.meta.env.VITE_SCHEDULE_SHEET_ID || undefined,
  apiKey: import.meta.env.VITE_GOOGLE_SHEETS_API_KEY || undefined,
});
