/**
 * Shift model shared by conflict detection and workload reports.
 * A "shift" is one person holding one match or one newsletter for a time interval. Pure, no React/store.
 */
import type { Assignment, ID, Match, Newsletter, NewsletterTask } from '@/types';
import { fromLocalInput, matchInterval } from './time';

export const DEFAULT_SHIFT_MINUTES = 60;

export type ShiftKind = 'match' | 'newsletter';

export interface Shift {
  kind: ShiftKind;
  /** match id or newsletter id */
  refId: ID;
  staffId: ID;
  /** epoch ms, half-open [start, end) */
  start: number;
  end: number;
  label: string;
}

export interface Concurrency {
  /** max simultaneous items inside the candidate interval, including the candidate itself */
  count: number;
  matches: number;
  newsletters: number;
}

const isActiveAssignmentLocal = (a: Assignment) => a.status !== 'cancelled' && a.status !== 'reassigned';
const isActiveMatchLocal = (m: Match) => m.status !== 'cancelled' && m.status !== 'postponed';

/** Instant (ms) of a newsletter's scheduled time in VN time. */
export const newsletterInstant = (n: Pick<Newsletter, 'date' | 'time'>): number => new Date(fromLocalInput(n.date, n.time)).getTime();

/** Shift window of a newsletter: [instant − shiftMinutes, instant]. Single definition used by shifts and slot checks. */
export function newsletterWindow(
  n: Pick<Newsletter, 'date' | 'time'>,
  shiftMinutes: number = DEFAULT_SHIFT_MINUTES,
): { start: Date; end: Date } {
  const end = newsletterInstant(n);
  return { start: new Date(end - shiftMinutes * 60_000), end: new Date(end) };
}

/**
 * One shift per (staff, newsletter): every task with a staffId, several kinds on one newsletter count once.
 * Interval = [date+time − shiftMinutes, date+time].
 */
export function newsletterShifts(
  newsletters: Newsletter[],
  tasks: NewsletterTask[],
  opts: { shiftMinutes?: number } = {},
): Shift[] {
  const minutes = opts.shiftMinutes ?? DEFAULT_SHIFT_MINUTES;
  const byId = new Map(newsletters.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const out: Shift[] = [];
  for (const t of tasks) {
    if (!t.staffId) continue;
    const n = byId.get(t.newsletterId);
    if (!n) continue;
    const key = `${t.staffId}|${n.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const w = newsletterWindow(n, minutes);
    out.push({
      kind: 'newsletter',
      refId: n.id,
      staffId: t.staffId,
      start: w.start.getTime(),
      end: w.end.getTime(),
      label: n.title || `Bản tin ${n.time}`,
    });
  }
  return out;
}

/**
 * One shift per (staff, match) for active assignments on active matches.
 * Interval = matchInterval (incl. the match's own buffers) widened by optional extra `bufferMin` both sides.
 */
export function matchShifts(
  matches: Match[],
  assignments: Assignment[],
  opts: { bufferMin?: number } = {},
): Shift[] {
  const extra = (opts.bufferMin ?? 0) * 60_000;
  const byId = new Map(matches.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const out: Shift[] = [];
  for (const a of assignments) {
    if (!isActiveAssignmentLocal(a)) continue;
    const m = byId.get(a.matchId);
    if (!m || !isActiveMatchLocal(m)) continue;
    const key = `${a.staffId}|${m.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const iv = matchInterval(m);
    out.push({
      kind: 'match',
      refId: m.id,
      staffId: a.staffId,
      start: iv.start.getTime() - extra,
      end: iv.end.getTime() + extra,
      label: m.title,
    });
  }
  return out;
}

const ms = (d: Date | number) => (d instanceof Date ? d.getTime() : d);

/**
 * Max number of items overlapping at one moment within the candidate interval (sweep line),
 * counting the candidate itself. `shifts` must already be filtered to one person.
 */
export function maxConcurrent(
  shifts: Shift[],
  candidate: { start: Date | number; end: Date | number; kind?: ShiftKind },
): Concurrency {
  const cs = ms(candidate.start);
  const ce = ms(candidate.end);
  const ck = candidate.kind ?? 'match';
  const events: { t: number; d: 1 | -1; kind: ShiftKind }[] = [];
  for (const s of shifts) {
    if (!(s.start < ce && s.end > cs)) continue;
    events.push({ t: Math.max(s.start, cs), d: 1, kind: s.kind }, { t: Math.min(s.end, ce), d: -1, kind: s.kind });
  }
  // ends before starts at the same instant (half-open intervals)
  events.sort((a, b) => a.t - b.t || a.d - b.d);
  let m = ck === 'match' ? 1 : 0;
  let n = ck === 'newsletter' ? 1 : 0;
  let best: Concurrency = { count: 1, matches: m, newsletters: n };
  for (const e of events) {
    if (e.kind === 'match') m += e.d;
    else n += e.d;
    if (m + n > best.count) best = { count: m + n, matches: m, newsletters: n };
  }
  return best;
}

/** "Trùng N việc cùng khung giờ (X trận, Y bản tin)" — zero parts omitted. */
export function concurrencyMessage(c: Concurrency): string {
  const parts = [c.matches > 0 && `${c.matches} trận`, c.newsletters > 0 && `${c.newsletters} bản tin`].filter(Boolean);
  return `Trùng ${c.count} việc cùng khung giờ (${parts.join(', ')})`;
}

/** Group shifts by staff id (build once per context, reuse across many checks). */
export function groupShiftsByStaff(shifts: Shift[]): Map<ID, Shift[]> {
  const m = new Map<ID, Shift[]>();
  for (const s of shifts) {
    const l = m.get(s.staffId);
    if (l) l.push(s);
    else m.set(s.staffId, [s]);
  }
  return m;
}

/** Newsletter shifts grouped by staff — the precomputed input of checkAssignment / staffWorkload. */
export const newsletterShiftsByStaff = (newsletters: Newsletter[], tasks: NewsletterTask[], opts: { shiftMinutes?: number } = {}): Map<ID, Shift[]> =>
  groupShiftsByStaff(newsletterShifts(newsletters, tasks, opts));
