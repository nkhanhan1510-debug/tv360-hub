import { addMinutes } from 'date-fns';
import { fromLocalInput } from '@/lib/time';
import type { Newsletter } from '@/types';

export const DEFAULT_NEWSLETTER_DURATION_MIN = 60;

/** [start, start + durationMin) of a newsletter in VN wall-clock time. */
export function newsletterInterval(n: Pick<Newsletter, 'date' | 'time'>, durationMin: number): { start: Date; end: Date } {
  const start = new Date(fromLocalInput(n.date, n.time));
  return { start, end: addMinutes(start, durationMin) };
}
