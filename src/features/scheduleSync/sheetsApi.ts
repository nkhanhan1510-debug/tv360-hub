import type { SheetGrid } from './types';
import { isYellowFormat, type SheetsCellFormat } from './yellow';

export interface SheetsApiResponse {
  sheets?: {
    data?: {
      rowData?: {
        values?: { formattedValue?: string; effectiveFormat?: SheetsCellFormat }[];
      }[];
    }[];
  }[];
}

const FIELDS =
  'sheets(data(rowData(values(formattedValue,effectiveFormat/backgroundColor,effectiveFormat/backgroundColorStyle))))';

export function sheetsApiUrl(sheetId: string, apiKey: string): string {
  const qs = new URLSearchParams({ includeGridData: 'true', ranges: 'A1:Z1000', fields: FIELDS, key: apiKey });
  return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?${qs.toString()}`;
}

/** Sheets API response (first sheet) -> grid; index + 1 == sheet row. */
export function gridFromApiResponse(json: SheetsApiResponse): SheetGrid {
  const rows = json.sheets?.[0]?.data?.[0]?.rowData ?? [];
  return rows.map((row) =>
    (row.values ?? []).map((v) => ({
      text: (v.formattedValue ?? '').trim(),
      yellow: isYellowFormat(v.effectiveFormat),
    })),
  );
}

export async function fetchSheetsApiGrid(
  sheetId: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SheetGrid> {
  const res = await fetchImpl(sheetsApiUrl(sheetId, apiKey));
  if (!res.ok) throw new Error(`Sheets API HTTP ${res.status}`);
  return gridFromApiResponse((await res.json()) as SheetsApiResponse);
}
