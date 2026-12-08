import { db, reloadCollection } from '@/data';
import { retentionCutoff } from '@/lib/retention';
import { nowISO } from '@/lib/time';
import { applyPlanAsync, newCompetitionNames, planSync } from './apply';
import { seenNamesFromRows } from './competitionAlias';
import { acquireDbLock, newRunId, releaseDbLock, withTabLock } from './lock';
import { readSyncSettings, writeSyncSettings } from './syncState';
import { fetchGvizGrid } from './gviz';
import { fetchSheetsApiAllGrids, parseTabs } from './sheetTabs';
import { readSyncConfig, type SyncConfig } from './syncConfig';
import { useSyncStatus } from './syncStatus';
import type { ParsedScheduleRow, SyncPreview, SyncResult } from './types';

/** Another client synced within this window -> skip (soft lock). */
export const SOFT_LOCK_MS = 4 * 60_000;

export { useSyncStatus } from './syncStatus';
export type { SyncSkipped, SyncState } from './syncStatus';
export { readSyncConfig, SYNC_INTERVAL_MS } from './syncConfig';
export type { SyncConfig } from './syncConfig';

export interface RunOptions {
  /** ignore the soft lock (manual "Sync now") */
  force?: boolean;
  config?: SyncConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const summary = (r: SyncResult) => r.error ? `Lỗi: ${r.error}` : `+${r.created} ~${r.updated} ?${r.missing} ↩${r.restored}`;

/** Soft lock check against app_settings.scheduleSync.lastRunAt. */
export function isLockedByOtherRun(nowMs: number): boolean {
  const last = readSyncSettings().lastRunAt;
  return !!last && nowMs - Date.parse(last) < SOFT_LOCK_MS && nowMs >= Date.parse(last);
}

/** Fetch -> parse -> reconcile -> apply. Never throws; updates `useSyncStatus`. Returns null when skipped. */
export async function runScheduleSync(opts: RunOptions = {}): Promise<SyncResult | null> {
  const { sheetId } = opts.config ?? readSyncConfig();
  if (!sheetId || useSyncStatus.getState().running) return null;
  const nowMs = (opts.now ?? Date.now)();
  if (!opts.force && isLockedByOtherRun(nowMs)) return null;
  return withTabLock(() => runLocked(opts, nowMs));
}

async function runLocked(opts: RunOptions, nowMs: number): Promise<SyncResult | null> {
  const { sheetId, apiKey } = opts.config ?? readSyncConfig();
  if (!sheetId) return null;
  const runId = newRunId();
  // marker first, re-read to confirm ownership; force only bypasses the lastRunAt window, not a live run
  if (!acquireDbLock(runId, nowMs)) return null;
  useSyncStatus.setState({ running: true });
  try {
    const hotKnown = !!apiKey;
    const parsed = await fetchAndParse(sheetId, apiKey, opts.fetchImpl);

    const at = new Date(nowMs).toISOString();
    const { kept, cutoff } = splitByCutoff(parsed.rows, nowMs);
    const plan = planSync(kept, { hotKnown, activeTabs: new Set(parsed.parsedTabs), cutoff });
    writeSyncSettings({ lastSeenCompetitionNames: seenNamesFromRows(parsed.rows) });
    const result = await applyPlanAsync(plan, at, { tabs: parsed.parsedTabs, skippedCount: parsed.skipped.length });
    releaseDbLock(runId, summary(result));
    const dupes = plan.duplicates.map((r) => ({ sheet: r.meta.__sheet ?? '', sheetRow: r.sheetRow, reason: 'Trùng dòng', raw: [r.competition, r.date, r.title] }));
    useSyncStatus.setState({
      running: false,
      lastRunAt: at,
      result,
      error: result.error ?? null,
      skipped: [...parsed.skipped.map((s) => ({ sheet: s.sheet, sheetRow: s.sheetRow, reason: s.reason, raw: s.raw })), ...dupes],
      inferredCount: parsed.rows.filter((r) => r.dateInferred).length,
      tabs: { found: parsed.foundTabs, selected: parsed.selectedTabs, skipped: parsed.skippedTabs },
      preview: null,
    });
    return result;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    releaseDbLock(runId, `Lỗi: ${msg}`);
    // unique sync_key violation etc. -> resync local state
    void reloadCollection('matches');
    useSyncStatus.setState({ running: false, error: msg, lastRunAt: nowISO() });
    return null;
  }
}

async function fetchAndParse(sheetId: string, apiKey: string | undefined, fetchImpl?: typeof fetch) {
  // gviz fallback reads a single unnamed visible sheet
  const tabs = apiKey ? await fetchSheetsApiAllGrids(sheetId, apiKey, fetchImpl) : [{ title: 'gviz', grid: await fetchGvizGrid(sheetId, fetchImpl) }];
  const parsed = parseTabs(tabs);
  if (!parsed.rows.length && !parsed.skipped.length) throw new Error('Không tìm thấy dòng tiêu đề (Giải đấu / Trận) trong Sheet');
  return parsed;
}

/** Drop rows dated before the retention cutoff (they would be purged anyway). */
export function splitByCutoff(rows: ParsedScheduleRow[], nowMs: number): { kept: ParsedScheduleRow[]; skippedOld: number; cutoff: string } {
  const cutoff = retentionCutoff(new Date(nowMs), db.settings().retentionMonths ?? 3);
  const kept = rows.filter((r) => r.date >= cutoff);
  return { kept, skippedOld: rows.length - kept.length, cutoff };
}

const hotCount = (rows: ParsedScheduleRow[]) => rows.filter((r) => r.hot).length;

/**
 * "Xem trước": fetch + parse + reconcile + resolve competitions. Writes NO matches/competitions and takes no lock;
 * only refreshes `scheduleSync.lastSeenCompetitionNames` so names can be mapped before the first sync.
 */
export async function previewScheduleSync(opts: Pick<RunOptions, 'config' | 'fetchImpl'> = {}): Promise<SyncPreview | null> {
  const { sheetId, apiKey } = opts.config ?? readSyncConfig();
  if (!sheetId || useSyncStatus.getState().running) return null;
  try {
    const parsed = await fetchAndParse(sheetId, apiKey, opts.fetchImpl);
    const { kept, skippedOld, cutoff } = splitByCutoff(parsed.rows, Date.now());
    const plan = planSync(kept, { hotKnown: !!apiKey, activeTabs: new Set(parsed.parsedTabs), cutoff });
    writeSyncSettings({ lastSeenCompetitionNames: seenNamesFromRows(parsed.rows) });
    const preview: SyncPreview = {
      created: plan.creates.length,
      updated: plan.updates.length,
      missing: plan.missing.length,
      restored: plan.restored.length,
      hot: hotCount(kept),
      newCompetitions: newCompetitionNames(plan),
      skippedOld,
      cutoff,
    };
    useSyncStatus.setState({ preview, error: null, tabs: { found: parsed.foundTabs, selected: parsed.selectedTabs, skipped: parsed.skippedTabs } });
    return preview;
  } catch (e) {
    useSyncStatus.setState({ error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}
