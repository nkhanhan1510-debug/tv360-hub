import { addDays, addMinutes } from 'date-fns';
import { formatInTimeZone, fromZonedTime, toZonedTime } from 'date-fns-tz';
import { vi } from 'date-fns/locale';
import type { DateStr, Match } from '@/types';

/** Application timezone. All display/input happens in this zone. */
export const TZ = 'Asia/Ho_Chi_Minh';

export type DateInput = string | Date | number;

const toDate = (d: DateInput): Date => (d instanceof Date ? d : new Date(d));

/** Current instant as ISO (UTC). */
export const nowISO = (): string => new Date().toISOString();

/** Returns a Date whose *local* fields (getHours, getDate…) equal VN wall-clock time. Use only for field reading. */
export const toZoned = (d: DateInput): Date => toZonedTime(toDate(d), TZ);

/** Convert VN wall-clock date 'yyyy-MM-dd' + time 'HH:mm' to an ISO (UTC) instant string. */
export function fromLocalInput(dateStr: string, timeStr = '00:00'): string {
  const [h = '0', m = '0'] = timeStr.split(':');
  const t = `${h.padStart(2, '0')}:${m.padStart(2, '0')}:00`;
  return fromZonedTime(`${dateStr}T${t}`, TZ).toISOString();
}

/** Format an instant in VN timezone using a date-fns pattern (Vietnamese locale). Default 'dd/MM/yyyy HH:mm'. */
export function formatVN(d: DateInput | null | undefined, pattern = 'dd/MM/yyyy HH:mm'): string {
  if (d === null || d === undefined || d === '') return '';
  const date = toDate(d);
  if (isNaN(date.getTime())) return '';
  return formatInTimeZone(date, TZ, pattern, { locale: vi });
}

/** VN local date 'yyyy-MM-dd' of an instant. */
export const localDateStr = (d: DateInput): DateStr => formatInTimeZone(toDate(d), TZ, 'yyyy-MM-dd');
/** VN local time 'HH:mm' of an instant. */
export const localTimeStr = (d: DateInput): string => formatInTimeZone(toDate(d), TZ, 'HH:mm');

type MatchTiming = Pick<Match, 'startAt' | 'durationMin'> & Partial<Pick<Match, 'bufferBeforeMin' | 'bufferAfterMin'>>;

/** Expected end (start + duration), ISO string. Buffers NOT included. */
export const matchEnd = (m: MatchTiming): string => addMinutes(new Date(m.startAt), m.durationMin).toISOString();

/** Duty interval incl. buffers: [start - bufferBefore, start + duration + bufferAfter). */
export function matchInterval(m: MatchTiming): { start: Date; end: Date } {
  const s = new Date(m.startAt);
  return {
    start: addMinutes(s, -(m.bufferBeforeMin ?? 0)),
    end: addMinutes(s, m.durationMin + (m.bufferAfterMin ?? 0)),
  };
}

/** Duty hours of a match incl. buffers. */
export const matchHours = (m: MatchTiming): number => {
  const { start, end } = matchInterval(m);
  return (end.getTime() - start.getTime()) / 3_600_000;
};

/** Night shift ends at this VN hour: a match starting 00:00–05:59 belongs to the previous evening's duty shift. */
export const NIGHT_END_HOUR = 6;

/** True when local start hour is in 00:00–05:59. */
export const isNightMatch = (d: DateInput): boolean => toZoned(d).getHours() < NIGHT_END_HOUR;

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;
export type WeekdayVN = (typeof WD)[number];

/** Short VN weekday: T2..T7 / CN. */
export const weekdayVN = (d: DateInput): WeekdayVN => WD[toZoned(d).getDay()];

/** Long VN weekday: 'Thứ Hai'…'Chủ Nhật'. */
export const weekdayLongVN = (d: DateInput): string =>
  ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][toZoned(d).getDay()];

/** "Đêm T5 → rạng sáng T6" for night matches (00:00–05:59), otherwise null. */
export function nightLabel(d: DateInput): string | null {
  if (!isNightMatch(d)) return null;
  const z = toZoned(d);
  const prev = WD[(z.getDay() + 6) % 7];
  return `Đêm ${prev} → rạng sáng ${WD[z.getDay()]}`;
}

/** Monday (VN local) of the week containing d, as 'yyyy-MM-dd'. Accepts ISO, Date or 'yyyy-MM-dd'. */
export function weekStart(d: DateInput = new Date()): DateStr {
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(fromLocalInput(d, '12:00')) : toDate(d);
  const z = toZoned(date);
  const diff = (z.getDay() + 6) % 7; // days since Monday
  return localDateStr(addDays(date, -diff));
}

/**
 * Duty day ("ca trực") of a match: its VN date, except a match in the early hours (00:00–05:59) belongs to the
 * previous evening's shift, e.g. 03:00 Friday ("Đêm T5 → rạng sáng T6") counts as Thursday, and 01:30 Monday counts as
 * Sunday of the previous week. Applies to all competitions.
 */
export function dutyDateStr(d: DateInput): DateStr {
  const day = localDateStr(d);
  return isNightMatch(d) ? addDaysStr(day, -1) : day;
}

/** Monday 'yyyy-MM-dd' of the duty week a match belongs to (Monday-night matches go to the previous week). */
export const matchWeekStart = (d: DateInput): DateStr => weekStart(dutyDateStr(d));

/** UTC instants bounding a duty week for matches: [Mon 06:00, next Mon 06:00) VN time. */
export function matchWeekRange(weekStartStr: DateStr): { start: Date; end: Date } {
  const h = `${String(NIGHT_END_HOUR).padStart(2, '0')}:00`;
  return { start: new Date(fromLocalInput(weekStartStr, h)), end: new Date(fromLocalInput(addDaysStr(weekStartStr, 7), h)) };
}

/** Add n days to a 'yyyy-MM-dd' string. */
export function addDaysStr(dateStr: DateStr, n: number): DateStr {
  return localDateStr(addDays(new Date(fromLocalInput(dateStr, '12:00')), n));
}

/** Shift a week start by n weeks. */
export const addWeeksStr = (weekStartStr: DateStr, n: number): DateStr => addDaysStr(weekStartStr, 7 * n);

/** The 7 local dates of a week (Mon..Sun). */
export const weekDays = (weekStartStr: DateStr): DateStr[] => Array.from({ length: 7 }, (_, i) => addDaysStr(weekStartStr, i));

/** UTC instants bounding a VN local week: [Mon 00:00, next Mon 00:00). */
export function weekRange(weekStartStr: DateStr): { start: Date; end: Date } {
  return { start: new Date(fromLocalInput(weekStartStr, '00:00')), end: new Date(fromLocalInput(addDaysStr(weekStartStr, 7), '00:00')) };
}

/** UTC instants bounding a VN local day: [00:00, next day 00:00). */
export function dayRange(dateStr: DateStr): { start: Date; end: Date } {
  return { start: new Date(fromLocalInput(dateStr, '00:00')), end: new Date(fromLocalInput(addDaysStr(dateStr, 1), '00:00')) };
}

/** Strict half-open overlap: aStart < bEnd && aEnd > bStart (touching ends do NOT overlap). */
export function overlaps(aStart: DateInput, aEnd: DateInput, bStart: DateInput, bEnd: DateInput): boolean {
  return toDate(aStart).getTime() < toDate(bEnd).getTime() && toDate(aEnd).getTime() > toDate(bStart).getTime();
}

/** Is instant inside [start,end)? */
export const isWithin = (d: DateInput, start: DateInput, end: DateInput): boolean => {
  const t = toDate(d).getTime();
  return t >= toDate(start).getTime() && t < toDate(end).getTime();
};

/** Label of a week: "Tuần 21/09 – 27/09/2026". */
export function weekLabel(weekStartStr: DateStr): string {
  const s = new Date(fromLocalInput(weekStartStr, '12:00'));
  const e = addDays(s, 6);
  return `Tuần ${formatVN(s, 'dd/MM')} – ${formatVN(e, 'dd/MM/yyyy')}`;
}
