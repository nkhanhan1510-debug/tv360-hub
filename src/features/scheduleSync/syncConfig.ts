export const SYNC_INTERVAL_MS = 5 * 60_000;

/**
 * Only tabs whose title matches this pattern are synced. Tested against the accent-stripped, lowercased title
 * (i.e. /^lịch trực thể thao tháng \d+/i after normalization). Competition tabs duplicate monthly matches.
 */
export const SYNC_TAB_PATTERN = /^lich truc the thao thang \d+/i;

export interface SyncConfig {
  sheetId?: string;
  apiKey?: string;
}

export const readSyncConfig = (): SyncConfig => ({
  sheetId: import.meta.env.VITE_SCHEDULE_SHEET_ID || undefined,
  apiKey: import.meta.env.VITE_GOOGLE_SHEETS_API_KEY || undefined,
});
