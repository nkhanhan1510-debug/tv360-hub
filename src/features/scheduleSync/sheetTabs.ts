import { gridFromApiResponse, type SheetsApiResponse } from './sheetsApi';
import { csvToGrid } from './gviz';
import { parseScheduleDetailed } from './parseSchedule';
import { norm } from '@/pages/matches/lib/pure';
import { SYNC_TAB_EXCLUDE_PATTERN } from './syncConfig';
import type { ParsedScheduleRow, SheetGrid, SkippedRow } from './types';

const FIELDS_ALL =
  'sheets(properties(title,hidden),data(rowData(values(formattedValue,effectiveFormat/backgroundColor,effectiveFormat/backgroundColorStyle))))';

export interface SheetTabGrid {
  title: string;
  grid: SheetGrid;
  /** tab hidden in the Sheet UI */
  hidden?: boolean;
}

type TabsResponse = {
  sheets?: ({ properties?: { title?: string; hidden?: boolean } } & NonNullable<SheetsApiResponse['sheets']>[number])[];
};

/** spreadsheets.get for ALL tabs (no `ranges`) in one call. */
export function sheetsApiAllUrl(sheetId: string, apiKey: string): string {
  const qs = new URLSearchParams({ includeGridData: 'true', fields: FIELDS_ALL, key: apiKey });
  return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?${qs.toString()}`;
}

export function gridsFromApiResponse(json: TabsResponse): SheetTabGrid[] {
  return (json.sheets ?? []).map((s, i) => ({
    title: s.properties?.title ?? `Sheet${i + 1}`,
    grid: gridFromApiResponse({ sheets: [s] }),
    hidden: s.properties?.hidden === true,
  }));
}

export async function fetchSheetsApiAllGrids(sheetId: string, apiKey: string, fetchImpl: typeof fetch = fetch): Promise<SheetTabGrid[]> {
  const res = await fetchImpl(sheetsApiAllUrl(sheetId, apiKey));
  if (!res.ok) throw new Error(`Sheets API HTTP ${res.status}`);
  return gridsFromApiResponse((await res.json()) as TabsResponse);
}

export const REASON_HIDDEN = 'tab đang ẩn';
export const REASON_PLAN_TAB = 'tab kế hoạch';
export const REASON_NO_HEADER = 'không tìm thấy dòng tiêu đề';

export interface SkippedTab {
  title: string;
  reason: string;
}

export interface TabsParseResult {
  rows: ParsedScheduleRow[];
  skipped: (SkippedRow & { sheet: string })[];
  /** tabs whose header row was not found (ignored) */
  ignoredTabs: string[];
  /** tabs with a detectable header (parsed OK) */
  parsedTabs: string[];
  /** every tab title found in the spreadsheet */
  foundTabs: string[];
  /** visible, non-plan tabs (attempted) */
  selectedTabs: string[];
  /** tabs not synced, with reason */
  skippedTabs: SkippedTab[];
}

/** Parse visible, non-plan tabs with a header row; others are skipped with a reason. Adds `__sheet` (tab title) to meta. */
export function parseTabs(tabs: SheetTabGrid[]): TabsParseResult {
  const out: TabsParseResult = { rows: [], skipped: [], ignoredTabs: [], parsedTabs: [], foundTabs: [], selectedTabs: [], skippedTabs: [] };
  for (const t of tabs) {
    out.foundTabs.push(t.title);
    const skipReason = SYNC_TAB_EXCLUDE_PATTERN.test(norm(t.title)) ? REASON_PLAN_TAB : t.hidden ? REASON_HIDDEN : null;
    if (skipReason) {
      out.skippedTabs.push({ title: t.title, reason: skipReason });
      continue;
    }
    out.selectedTabs.push(t.title);
    const res = parseScheduleDetailed(t.grid, { tabTitle: t.title });
    if (!res.rows.length && !res.skipped.length) {
      out.ignoredTabs.push(t.title);
      out.skippedTabs.push({ title: t.title, reason: REASON_NO_HEADER });
      continue;
    }
    out.parsedTabs.push(t.title);
    for (const r of res.rows) out.rows.push({ ...r, meta: { ...r.meta, __sheet: t.title } });
    for (const s of res.skipped) out.skipped.push({ ...s, sheet: t.title });
  }
  return out;
}

export { csvToGrid };
