import { fromLocalInput } from '@/lib/time';
import { parseDateCell, parseTimeCell, splitTeams, swapDayMonthText } from '@/lib/scheduleParsing';
import { norm } from '@/pages/matches/lib/pure';
import { makeSyncKey } from './syncKey';
import type { GridCell, ParsedScheduleRow, ScheduleParseResult, SheetGrid, SkippedRow } from './types';

const DEFAULT_DURATION_MIN = 120;
const DAY_MIN = 24 * 60;

type Field = 'competition' | 'stage' | 'title' | 'date' | 'weekday' | 'start' | 'end' | 'channel' | 'exclusive';

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Minutes from start to end; end <= start means it crosses midnight. */
export function durationMinutes(start: string, end: string | null): number {
  if (!end) return DEFAULT_DURATION_MIN;
  const diff = toMin(end) - toMin(start);
  return diff > 0 ? diff : diff + DAY_MIN;
}

function fieldFor(header: string): Field | null {
  const n = norm(header);
  if (n === 'giai dau') return 'competition';
  if (n === 'tran' || n === 'tran dau') return 'title';
  if (n === 'ngay') return 'date';
  if (n === 'thu') return 'weekday';
  if (n.startsWith('vong') || n.startsWith('bang')) return 'stage';
  if (n.startsWith('thoi gian ket thuc') || n === 'gio ket thuc') return 'end';
  if (n.startsWith('thoi gian bat dau') || n === 'gio bat dau' || n === 'thoi gian' || n === 'gio') return 'start';
  if (n.startsWith('kenh')) return 'channel';
  if (n === 'doc quyen') return 'exclusive';
  return null;
}

/** Header row = row having both a "Giải đấu" and a "Trận" cell. Returns row index or -1. */
export function findHeaderRow(grid: SheetGrid): number {
  return grid.findIndex((row) => {
    const ns = row.map((c) => norm(c.text));
    return ns.includes('giai dau') && ns.some((n) => n === 'tran' || n === 'tran dau');
  });
}

/** "Thứ 7" -> 6, "Thứ 2" -> 1, "Chủ nhật"/"CN" -> 0 (JS getUTCDay numbering). null if unreadable. */
export function parseWeekday(s: string): number | null {
  const n = norm(s);
  if (n === 'cn' || n.startsWith('chu nhat')) return 0;
  const m = n.match(/^(?:thu\s*)?([2-7])$/);
  return m ? Number(m[1]) - 1 : null;
}

/** First date on/after `prev` (within 7 days) whose weekday is `wd`; same date if it already matches. */
export function inferDateFrom(prev: string, wd: number): string {
  const base = new Date(`${prev}T00:00:00Z`);
  const delta = (wd - base.getUTCDay() + 7) % 7;
  return new Date(base.getTime() + delta * 86_400_000).toISOString().slice(0, 10);
}

export const REASON_MONTH_MISMATCH = 'Ngày không khớp tháng của tab';
export const REASON_WEEKDAY_MISMATCH = 'Ngày không khớp thứ';

/** "Lịch trực thể thao tháng 3" -> 3. null when the title has no month. */
export function tabMonth(title: string | undefined): number | null {
  const m = norm(title).match(/thang (\d{1,2})\b/);
  const n = m ? Number(m[1]) : NaN;
  return n >= 1 && n <= 12 ? n : null;
}

/** Circular distance between two months (Dec <-> Jan = 1). */
const monthDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b);
  return Math.min(d, 12 - d);
};

const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

/**
 * Pick the date for a raw cell: d/m first, then (when d/m fails the tab-month or weekday check) m/d.
 * Returns the date, or a skip reason.
 */
function resolveDate(rawDate: string, month: number | null, wd: number | null): { date: string } | { reason: string } {
  const primary = parseDateCell(rawDate);
  if (!primary) return { reason: `Ngày không hợp lệ: "${rawDate}"` };
  const check = (d: string): string | null => {
    if (month !== null && monthDistance(Number(d.slice(5, 7)), month) > 1) return REASON_MONTH_MISMATCH;
    if (wd !== null && weekdayOf(d) !== wd) return REASON_WEEKDAY_MISMATCH;
    return null;
  };
  const failure = check(primary);
  if (!failure) return { date: primary };
  const swappedText = swapDayMonthText(rawDate);
  const swapped = swappedText ? parseDateCell(swappedText) : null;
  if (swapped && !check(swapped)) return { date: swapped };
  return { reason: failure };
}

export function parseSchedule(grid: SheetGrid, opts: ParseOptions = {}): ParsedScheduleRow[] {
  return parseScheduleDetailed(grid, opts).rows;
}

export interface ParseOptions {
  /** tab title, used to read "tháng N" for the date sanity check */
  tabTitle?: string;
}

export function parseScheduleDetailed(grid: SheetGrid, opts: ParseOptions = {}): ScheduleParseResult {
  const month = tabMonth(opts.tabTitle);
  const empty: ScheduleParseResult = { rows: [], skipped: [] };
  const h = findHeaderRow(grid);
  if (h < 0) return empty;
  // column A holds the merged banner text, not a real header
  const headers = grid[h].map((c, i) => (i === 0 ? 'STT' : c.text.trim()));
  const col: Partial<Record<Field, number>> = {};
  headers.forEach((t, i) => {
    const f = i === 0 ? null : fieldFor(t);
    if (f && col[f] === undefined) col[f] = i;
  });
  // no "Độc quyền" header: the header-less column right after "Quảng Cáo"
  if (col.exclusive === undefined) {
    const ad = headers.findIndex((t) => norm(t) === 'quang cao');
    if (ad >= 0 && ad + 1 < headers.length && !headers[ad + 1]) col.exclusive = ad + 1;
  }
  if (col.competition === undefined || col.title === undefined || col.date === undefined || col.start === undefined) {
    return empty;
  }

  // HOT = the "Trận" (title) cell is yellow, even if nothing else in the row is
  const isHotRow = (cells: GridCell[]): boolean => !!cells[col.title!]?.yellow;

  const out: ParsedScheduleRow[] = [];
  const skipped: SkippedRow[] = [];
  let lastDate: string | null = null;
  for (let r = h + 1; r < grid.length; r++) {
    const cells = grid[r];
    const get = (f: Field): string => (col[f] === undefined ? '' : (cells[col[f]!]?.text ?? '').trim());
    const title = get('title');
    // competition tabs often leave the competition column empty -> fall back to the tab title
    const competition = get('competition') || (opts.tabTitle ?? '').trim();
    const rawDate = get('date');
    const time = parseTimeCell(get('start'));
    const raw = cells.map((c) => c.text.trim());
    if (raw.every((t, i) => i === 0 || !t)) continue; // blank row (only STT)
    const skip = (reason: string) => skipped.push({ sheetRow: r + 1, reason, raw });
    let date: string | null = null;
    let dateInferred = false;
    if (rawDate) {
      const resolved = resolveDate(rawDate, month, parseWeekday(get('weekday')));
      if ('reason' in resolved) {
        if (title && competition) {
          skip(resolved.reason);
          continue;
        }
      } else date = resolved.date;
    } else {
      // vertically merged date cell: infer from previous dated row + weekday
      const wd = parseWeekday(get('weekday'));
      if (lastDate && wd !== null) {
        date = inferDateFrom(lastDate, wd);
        dateInferred = true;
      } else {
        skip(lastDate ? 'Thiếu ngày và không đọc được thứ' : 'Thiếu ngày và không có dòng trước để suy ra');
        continue;
      }
    }
    if (!title || !competition) {
      skip('Thiếu giải đấu hoặc tên trận');
      continue;
    }
    if (!date) {
      skip(`Ngày không hợp lệ: "${rawDate}"`);
      continue;
    }
    if (!time) {
      skip('Thiếu hoặc sai giờ bắt đầu');
      continue;
    }
    lastDate = date;

    const teams = splitTeams(title);
    const meta: Record<string, string> = {};
    headers.forEach((key, i) => {
      const v = cells[i]?.text.trim();
      if (key && v) meta[key] = v;
    });

    out.push({
      sheetRow: r + 1,
      competition,
      title,
      home: teams?.[0],
      away: teams?.[1],
      date,
      ...(dateInferred ? { dateInferred: true } : {}),
      time,
      startAt: fromLocalInput(date, time),
      durationMin: durationMinutes(time, parseTimeCell(get('end'))),
      channel: get('channel') || undefined,
      hot: isHotRow(cells),
      ...(col.exclusive !== undefined ? { exclusive: norm(cells[col.exclusive]?.text ?? '').includes('doc quyen') } : {}),
      meta,
      syncKey: makeSyncKey(competition, date, title),
    });
  }
  return { rows: out, skipped };
}
