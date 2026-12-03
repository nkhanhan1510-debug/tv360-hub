import Papa from 'papaparse';
import type { SheetGrid } from './types';

export const gvizCsvUrl = (sheetId: string): string =>
  `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv`;

/** CSV text -> grid. Blank rows are kept so index + 1 == sheet row. CSV carries no colors. */
export function csvToGrid(text: string): SheetGrid {
  const clean = text.replace(/^﻿/, '');
  const res = Papa.parse<string[]>(clean, { skipEmptyLines: false });
  return (res.data as unknown[][]).map((r) => r.map((c) => ({ text: String(c ?? '').trim(), yellow: false })));
}

/** Fallback fetch (public sheet, no API key). Never reports HOT. */
export async function fetchGvizGrid(sheetId: string, fetchImpl: typeof fetch = fetch): Promise<SheetGrid> {
  const res = await fetchImpl(gvizCsvUrl(sheetId));
  if (!res.ok) throw new Error(`gviz HTTP ${res.status}`);
  return csvToGrid(await res.text());
}
