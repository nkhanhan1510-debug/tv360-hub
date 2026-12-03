import { create } from 'zustand';
import type { SyncResult } from './types';

export interface SyncSkipped {
  sheet: string;
  sheetRow: number;
  reason: string;
  raw: string[];
}

export interface SyncState {
  running: boolean;
  lastRunAt: string | null;
  result: SyncResult | null;
  error: string | null;
  skipped: SyncSkipped[];
  /** rows whose date was inferred from the previous row + weekday */
  inferredCount: number;
}

export const useSyncStatus = create<SyncState>(() => ({ running: false, lastRunAt: null, result: null, error: null, skipped: [], inferredCount: 0 }));
