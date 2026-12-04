import { reloadCollection } from '@/data';
import { nowISO } from '@/lib/time';
import { applyPlan, planSync } from './apply';
import { acquireDbLock, newRunId, releaseDbLock, withTabLock } from './lock';
import { readSyncSettings } from './syncState';
import { fetchGvizGrid } from './gviz';
import { fetchSheetsApiAllGrids, parseTabs } from './sheetTabs';
import { readSyncConfig, type SyncConfig } from './syncConfig';
import { useSyncStatus } from './syncStatus';
import type { SyncResult } from './types';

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

const summary = (r: SyncResult) => `+${r.created} ~${r.updated} ?${r.missing} ↩${r.restored}`;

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
    const tabs = apiKey
      ? await fetchSheetsApiAllGrids(sheetId, apiKey, opts.fetchImpl)
      : [{ title: 'gviz', grid: await fetchGvizGrid(sheetId, opts.fetchImpl) }];
    // gviz fallback reads a single unnamed sheet -> no tab filtering
    const parsed = parseTabs(tabs, apiKey ? {} : { tabPattern: /./ });
    if (!parsed.rows.length && !parsed.skipped.length) throw new Error('Không tìm thấy dòng tiêu đề (Giải đấu / Trận) trong Sheet');

    const at = new Date(nowMs).toISOString();
    const plan = planSync(parsed.rows, { hotKnown, activeTabs: new Set(parsed.parsedTabs) });
    const result = applyPlan(plan, at);
    releaseDbLock(runId, summary(result));
    const dupes = plan.duplicates.map((r) => ({ sheet: r.meta.__sheet ?? '', sheetRow: r.sheetRow, reason: 'Trùng dòng', raw: [r.competition, r.date, r.title] }));
    useSyncStatus.setState({
      running: false,
      lastRunAt: at,
      result,
      error: null,
      skipped: [...parsed.skipped.map((s) => ({ sheet: s.sheet, sheetRow: s.sheetRow, reason: s.reason, raw: s.raw })), ...dupes],
      inferredCount: parsed.rows.filter((r) => r.dateInferred).length,
      tabs: { found: parsed.foundTabs, selected: parsed.selectedTabs, skipped: parsed.skippedTabs },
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
