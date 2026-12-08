import type { ProductRow } from '@/features/products';
import { formatMSS } from '@/features/products';

export interface DoiSoatOptions {
  /** 'YYYY-MM' */
  month: string;
  rows: readonly ProductRow[];
  /** one sheet per member (named by display name) instead of a single "T<m>" sheet */
  perMember?: boolean;
  fetchImpl?: typeof fetch;
  /** result of prefetchImages; fetched here when omitted */
  prefetched?: PrefetchResult;
}

export interface ImageError {
  linkId: string;
  title: string;
  owner: string;
  reason: string;
}

export interface PrefetchResult {
  images: Map<string, Img>;
  imageErrors: ImageError[];
}

export const HEADERS = ['TT', 'Hạng mục', 'Tiêu đề', 'Thời lượng', 'Ngày public', 'Link', 'Ảnh sản phẩm', 'Người làm'] as const;
const WIDTHS = [6, 22, 44, 12, 14, 40, 22, 20];
const IMG_W = 120;
const IMG_H = 68;
const ROW_H_PT = 54;
const FETCH_TIMEOUT_MS = 8000;
const MAX_CONCURRENT = 6;

export const fmtDate = (d: string | null): string => {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}`;
};

export const sortRows = (rows: readonly ProductRow[]): ProductRow[] =>
  [...rows].sort((a, b) => a.categoryName.localeCompare(b.categoryName, 'vi') || (a.publishedAt ?? '').localeCompare(b.publishedAt ?? ''));

/** Excel sheet names: max 31 chars, none of : \ / ? * [ ] */
export function sheetName(raw: string, used: Set<string>): string {
  const base = (raw.replace(/[:\\/?*[\]]/g, ' ').trim() || 'Sheet').slice(0, 31);
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 1)}_${i}`;
  used.add(name.toLowerCase());
  return name;
}

export interface Img {
  buffer: ArrayBuffer;
  ext: 'png' | 'jpeg' | 'gif';
}

async function fetchImage(url: string, f: typeof fetch): Promise<Img | null> {
  if (!/^https:\/\//i.test(url)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await f(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const type = (res.headers?.get?.('content-type') ?? '').toLowerCase();
    const ext = type.includes('png') ? 'png' : type.includes('gif') ? 'gif' : type.includes('jpeg') || type.includes('jpg') ? 'jpeg' : null;
    if (!ext) return null;
    return { buffer: await res.arrayBuffer(), ext };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAll(urls: string[], f: typeof fetch): Promise<Map<string, Img | null>> {
  const out = new Map<string, Img | null>();
  const queue = [...new Set(urls)];
  const worker = async () => {
    for (let u = queue.shift(); u !== undefined; u = queue.shift()) out.set(u, await fetchImage(u, f));
  };
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT, queue.length) }, worker));
  return out;
}

/** Downloads every row's thumbnail up-front; rows with no/failed image are returned as imageErrors. */
export async function prefetchImages(rows: readonly ProductRow[], fetchImpl?: typeof fetch): Promise<PrefetchResult> {
  const f = fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const fetched = await fetchAll(
    rows.map((r) => r.thumbnailUrl).filter((u): u is string => !!u),
    f,
  );
  const images = new Map<string, Img>();
  const imageErrors: ImageError[] = [];
  for (const r of rows) {
    const img = r.thumbnailUrl ? fetched.get(r.thumbnailUrl) : null;
    if (img) images.set(r.linkId, img);
    else imageErrors.push({ linkId: r.linkId, title: r.title, owner: r.staffName || 'Chưa rõ', reason: r.thumbnailUrl ? 'Không tải được ảnh' : 'Chưa có ảnh' });
  }
  return { images, imageErrors };
}

/** Builds the reconciliation workbook (exceljs loaded lazily). Missing images stay empty, flagged red with a note. */
export async function buildDoiSoatWorkbook(opts: DoiSoatOptions) {
  const { default: ExcelJS } = await import('exceljs');
  const [, mm] = opts.month.split('-');
  const m = String(Number(mm));
  const sorted = sortRows(opts.rows);
  const { images } = opts.prefetched ?? (await prefetchImages(sorted, opts.fetchImpl));

  const memberOf = (r: ProductRow) => r.staffName || 'Chưa rõ';
  const groups: { name: string; rows: ProductRow[] }[] = opts.perMember
    ? [...new Set(sorted.map(memberOf))].map((n) => ({ name: n, rows: sorted.filter((r) => memberOf(r) === n) }))
    : [{ name: `T${m}`, rows: sorted }];
  if (groups.length === 0) groups.push({ name: `T${m}`, rows: [] });

  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  for (const g of groups) {
    const ws = wb.addWorksheet(sheetName(g.name, used), { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
    ws.columns = HEADERS.map((h, i) => ({ header: h, width: WIDTHS[i] }));
    ws.getRow(1).font = { bold: true };
    g.rows.forEach((r, i) => {
      const row = ws.addRow([
        i + 1,
        r.categoryName,
        r.title,
        r.isVideo ? formatMSS(r.durationSec) : '',
        fmtDate(r.publishedAt),
        { text: r.url, hyperlink: r.url },
        '',
        r.staffName,
      ]);
      const img = images.get(r.linkId);
      if (img) {
        const id = wb.addImage({ buffer: img.buffer as never, extension: img.ext });
        ws.addImage(id, { tl: { col: 6.05, row: row.number - 1 + 0.05 }, ext: { width: IMG_W, height: IMG_H } });
        row.height = ROW_H_PT;
      } else {
        const cell = row.getCell(7);
        cell.value = null;
        cell.note = 'Thiếu ảnh';
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF9999' } };
      }
      row.alignment = { vertical: 'middle', wrapText: true };
    });
  }
  return wb;
}

export interface ExportResult {
  exported: boolean;
  imageErrors: ImageError[];
}

/**
 * Exports only when every thumbnail could be fetched, unless `ignoreImageErrors` is set
 * (then failed cells are left empty with a "Thiếu ảnh" note).
 */
export async function exportDoiSoat(opts: DoiSoatOptions & { ignoreImageErrors?: boolean }): Promise<ExportResult> {
  const prefetched = opts.prefetched ?? (await prefetchImages(opts.rows, opts.fetchImpl));
  if (prefetched.imageErrors.length > 0 && !opts.ignoreImageErrors) return { exported: false, imageErrors: prefetched.imageErrors };
  const wb = await buildDoiSoatWorkbook({ ...opts, prefetched });
  const buf = await wb.xlsx.writeBuffer();
  const [y, mm] = opts.month.split('-');
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `DOI_SOAT_T${Number(mm)}_${y}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { exported: true, imageErrors: prefetched.imageErrors };
}
