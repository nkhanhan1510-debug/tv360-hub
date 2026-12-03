export const SYNC_INTERVAL_MS = 5 * 60_000;

export interface SyncConfig {
  sheetId?: string;
  apiKey?: string;
}

export const readSyncConfig = (): SyncConfig => ({
  sheetId: import.meta.env.VITE_SCHEDULE_SHEET_ID || undefined,
  apiKey: import.meta.env.VITE_GOOGLE_SHEETS_API_KEY || undefined,
});
