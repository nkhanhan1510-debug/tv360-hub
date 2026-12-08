import { localDateStr } from './time';

/** First day of the VN month `offset` months from the month of `now`, as {year, month(1-12)}. */
function shiftMonth(now: Date, offset: number): { year: number; month: number } {
  const [y, m] = localDateStr(now).split('-').map(Number);
  const idx = y * 12 + (m - 1) + offset;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}
const ymd = ({ year, month }: { year: number; month: number }): string => `${year}-${String(month).padStart(2, '0')}-01`;

/** Data dated before this VN day ('YYYY-MM-DD') is purged: 1st of (current month − (months−1)). */
export function retentionCutoff(now: Date, months = 3): string {
  return ymd(shiftMonth(now, -(Math.max(1, months) - 1)));
}

/** First day of the next VN month ('YYYY-MM-DD') — when the next purge runs. */
export function nextPurgeDate(now: Date): string {
  return ymd(shiftMonth(now, 1));
}

/** The VN month (1-12) that will be deleted on nextPurgeDate (the oldest kept month today). */
export function monthToPurge(now: Date, months = 3): { year: number; month: number } {
  return shiftMonth(now, -(Math.max(1, months) - 1));
}
