import type { DateStr, ID, ISODate, Match } from '@/types';

/** One row parsed from the schedule Google Sheet. */
export interface ParsedScheduleRow {
  /** 1-based sheet row number */
  sheetRow: number;
  competition: string;
  title: string;
  home?: string;
  away?: string;
  date: DateStr;
  /** date cell was empty (merged) and inferred from previous row + weekday */
  dateInferred?: boolean;
  /** 'HH:mm' (VN local) */
  time: string;
  /** ISO start (derived from date + time) */
  startAt: ISODate;
  durationMin: number;
  channel?: string;
  /** row background is yellow */
  hot: boolean;
  /** 'Độc quyền' column; undefined when the sheet has no such column */
  exclusive?: boolean;
  /** raw cells (incl. free-text staff columns), read-only hints */
  meta: Record<string, string>;
  syncKey: string;
}

export interface SyncUpdate {
  matchId: ID;
  patch: Partial<Match>;
}

/** Output of the pure reconcile step. */
export interface SyncPlan {
  creates: ParsedScheduleRow[];
  updates: SyncUpdate[];
  /** matches no longer present in the sheet -> set sheetMissingAt */
  missing: ID[];
  /** matches that reappeared -> clear sheetMissingAt */
  restored: ID[];
  unchanged: number;
  /** rows repeating a syncKey already in this read (not synced) */
  duplicates: ParsedScheduleRow[];
}

/** Dry-run summary ("Xem trước"): nothing was written. */
export interface SyncPreview {
  created: number;
  updated: number;
  missing: number;
  restored: number;
  hot: number;
  newCompetitions: string[];
  /** rows older than the retention cutoff that were not synced */
  skippedOld: number;
  /** retention cutoff 'YYYY-MM-DD' */
  cutoff: string;
}

export interface SyncResult {
  created: number;
  updated: number;
  missing: number;
  restored: number;
  error?: string;
}

/** One grid cell as read from the Sheet: display text + whether its background is yellow. */
export interface GridCell {
  text: string;
  yellow: boolean;
}

export type SheetGrid = GridCell[][];

/** A non-blank row that could not be read. */
export interface SkippedRow {
  sheetRow: number;
  reason: string;
  raw: string[];
}

export interface ScheduleParseResult {
  rows: ParsedScheduleRow[];
  skipped: SkippedRow[];
}
