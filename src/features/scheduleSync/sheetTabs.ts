import { gridFromApiResponse, type SheetsApiResponse } from './sheetsApi';
import { csvToGrid } from './gviz';
import { parseScheduleDetailed } from './parseSchedule';
import { norm } from '@/pages/matches/lib/pure';
import { SYNC_TAB_PATTERN } from './syncConfig';
import type { ParsedScheduleRow, SheetGrid, SkippedRow } from './types';

const FIELDS_ALL =
  'sheets(properties(title),data(rowData(values(formattedValue,effectiveFormat/backgroundColor,effectiveFormat/backgroundColorStyle))))';

export interface SheetTabGrid {
  title: string;
  grid: SheetGrid;
}

type TabsResponse = {
  sheets?: ({ properties?: { title?: string } } & NonNullable<SheetsApiResponse['sheets']>[number])[];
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
  }));
}

export async function fetchSheetsApiAllGrids(sheetId: string, apiKey: string, fetchImpl: typeof fetch = fetch): Promise<SheetTabGrid[]> {
  const res = await fetchImpl(sheetsApiAllUrl(sheetId, apiKey));
  if (!res.ok) throw new Error(`Sheets API HTTP ${res.status}`);
  return gridsFromApiResponse((await res.json()) as TabsResponse);
}

export const REASON_TAB_PATTERN = 'không khớp mẫu tab';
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
  /** tabs matching the pattern (attempted) */
  selectedTabs: string[];
  /** tabs not synced, with reason */
  skippedTabs: SkippedTab[];
}

export interface ParseTabsOptions {
  /** matched against the accent-stripped, lowercased tab title; default SYNC_TAB_PATTERN */
  tabPattern?: RegExp;
}

/** Parse tabs matching the pattern; others are skipped. Adds `sheet` (tab title) to meta. */
export function parseTabs(tabs: SheetTabGrid[], opts: ParseTabsOptions = {}): TabsParseResult {
  const pattern = opts.tabPattern ?? SYNC_TAB_PATTERN;
  const out: TabsParseResult = { rows: [], skipped: [], ignoredTabs: [], parsedTabs: [], foundTabs: [], selectedTabs: [], skippedTabs: [] };
  for (const t of tabs) {
    out.foundTabs.push(t.title);
    if (!pattern.test(norm(t.title))) {
      out.skippedTabs.push({ title: t.title, reason: REASON_TAB_PATTERN });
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
