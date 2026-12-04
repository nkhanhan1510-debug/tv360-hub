import { create } from 'zustand';
import type { SyncPreview, SyncResult } from './types';

export interface SyncSkipped {
  sheet: string;
  sheetRow: number;
  reason: string;
  raw: string[];
}

export interface SyncTabs {
  found: string[];
  selected: string[];
  skipped: { title: string; reason: string }[];
}

export interface SyncState {
  running: boolean;
  lastRunAt: string | null;
  result: SyncResult | null;
  error: string | null;
  skipped: SyncSkipped[];
  /** rows whose date was inferred from the previous row + weekday */
  inferredCount: number;
  tabs: SyncTabs | null;
  preview: SyncPreview | null;
}

export const useSyncStatus = create<SyncState>(() => ({ running: false, lastRunAt: null, result: null, error: null, skipped: [], inferredCount: 0, tabs: null, preview: null }));
