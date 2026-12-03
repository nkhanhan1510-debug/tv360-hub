import Papa from 'papaparse';
import * as XLSX from 'xlsx';

export type Row = Record<string, string | number | boolean | null | undefined>;

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download rows as UTF-8 CSV (with BOM so Excel shows Vietnamese correctly). Column order = keys of first row unless `columns` given. */
export function exportCSV(rows: Row[], fileName: string, columns?: string[]) {
  const csv = Papa.unparse(rows, columns ? { columns } : undefined);
  download(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), fileName.endsWith('.csv') ? fileName : fileName + '.csv');
}

/** Download rows as .xlsx. Pass `sheets` for multiple sheets: { 'Tên sheet': rows }. */
export function exportXLSX(rowsOrSheets: Row[] | Record<string, Row[]>, fileName: string, sheetName = 'Sheet1') {
  const wb = XLSX.utils.book_new();
  const sheets = Array.isArray(rowsOrSheets) ? { [sheetName]: rowsOrSheets } : rowsOrSheets;
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name.slice(0, 31));
  }
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : fileName + '.xlsx');
}

/** Download a plain text file (e.g. .ics). */
export function downloadText(content: string, fileName: string, mime = 'text/plain;charset=utf-8') {
  download(new Blob([content], { type: mime }), fileName);
}
