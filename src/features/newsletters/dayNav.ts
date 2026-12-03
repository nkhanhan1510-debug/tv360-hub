import { addDaysStr, localDateStr } from '@/lib/time';
import type { DateStr } from '@/types';

/** Today's date in Vietnam time. */
export const todayVN = (now: Date = new Date()): DateStr => localDateStr(now);
export const prevDay = (d: DateStr): DateStr => addDaysStr(d, -1);
export const nextDay = (d: DateStr): DateStr => addDaysStr(d, 1);
