/**
 * Pure helpers for busy slots / assignments / swaps (no store or React imports → unit-testable).
 * Side-effecting actions live in ./assignmentActions.ts (which re-exports everything here).
 */
import type {
  AppSettings,
  Assignment,
  AssignmentRole,
  AvailabilityConfirmation,
  BusySlot,
  DateStr,
  ID,
  Match,
  Newsletter,
  NewsletterTask,
  SchedulePublication,
  Staff,
} from '@/types';
import { checkAssignment, isActiveAssignment, isActiveMatch, levelRank, parallelLevelFor, type ConflictResult } from '@/lib/conflicts';
import type { Shift } from '@/lib/shifts';
import { addDaysStr, dayRange, fromLocalInput, matchInterval, matchWeekRange, weekRange } from '@/lib/time';

const DAY_MS = 86_400_000;

export interface BoardContext {
  matches: Match[];
  assignments: Assignment[];
  busySlots: BusySlot[];
  confirmations: AvailabilityConfirmation[];
  settings: Pick<AppSettings, 'maxParallelMatches' | 'minRestHours' | 'highWorkloadPct'>;
  staff: Staff[];
  /** optional: newsletter shifts count toward parallel check & workload totals */
  newsletters?: Newsletter[];
  newsletterTasks?: NewsletterTask[];
  shiftMinutes?: number;
  /** optional precomputed newsletter shifts per staff (perf) */
  newsletterShiftsByStaff?: Map<ID, Shift[]>;
}

/** Workload extra (newsletter data) of a board context, or undefined when not provided. */
export const workloadExtra = (ctx: Pick<BoardContext, 'newsletters' | 'newsletterTasks' | 'shiftMinutes'>) =>
  ctx.newsletters && ctx.newsletterTasks
    ? { newsletters: ctx.newsletters, newsletterTasks: ctx.newsletterTasks, shiftMinutes: ctx.shiftMinutes }
    : undefined;

/** Run the conflict check of `staff` for `match` against the given context. */
export function checkFor(ctx: BoardContext, match: Match, staff: Staff, excludeAssignmentId?: ID): ConflictResult {
  return checkAssignment({
    match,
    staff,
    allMatches: ctx.matches,
    assignments: ctx.assignments,
    busySlots: ctx.busySlots,
    confirmations: ctx.confirmations,
    settings: ctx.settings,
    excludeAssignmentId,
    allStaff: ctx.staff,
    newsletters: ctx.newsletters,
    newsletterTasks: ctx.newsletterTasks,
    shiftMinutes: ctx.shiftMinutes,
    newsletterShiftsByStaff: ctx.newsletterShiftsByStaff,
    parallelLevel: parallelLevelFor,
  });
}

/** Staff who can be put on duty (active, not viewer). */
export const assignableStaff = (staff: Staff[]) => staff.filter((s) => s.status === 'active' && s.systemRole !== 'viewer');

const lower = (s: string) => s.toLowerCase().normalize('NFC');

/** Active roles sorted, plus the ids of "Trực chính" and "Hỗ trợ" (fallback: 1st / 2nd role). */
export function roleIds(roles: AssignmentRole[]): { main: ID; support: ID; sorted: AssignmentRole[] } {
  const sorted = roles.filter((r) => r.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
  const main = sorted.find((r) => lower(r.name).includes('chính')) ?? sorted[0];
  const support = sorted.find((r) => lower(r.name).includes('hỗ trợ')) ?? sorted.find((r) => r.id !== main?.id) ?? main;
  return { main: main?.id ?? '', support: support?.id ?? '', sorted };
}

/** "Trực chính" if the match has no active assignment yet, otherwise "Hỗ trợ". */
export function pickRoleId(matchId: ID, roles: AssignmentRole[], assignments: Assignment[], excludeAssignmentId?: ID): ID {
  const { main, support } = roleIds(roles);
  const has = assignments.some((a) => a.matchId === matchId && a.id !== excludeAssignmentId && isActiveAssignment(a));
  return has ? support : main;
}

/** Active assignments of a match. */
export const matchAssignments = (matchId: ID, assignments: Assignment[]) =>
  assignments.filter((a) => a.matchId === matchId && isActiveAssignment(a));

/** How many more staff the match needs (>= 0). */
export const missingStaff = (m: Match, assignments: Assignment[]) =>
  Math.max(0, (m.requiredStaff || 1) - matchAssignments(m.id, assignments).length);

/** Matches whose start falls in the duty week [Mon 06:00, next Mon 06:00): Monday-night matches belong to the previous week. */
export function matchesInWeek(matches: Match[], ws: DateStr): Match[] {
  const { start, end } = matchWeekRange(ws);
  return matches
    .filter((m) => {
      const t = new Date(m.startAt).getTime();
      return t >= start.getTime() && t < end.getTime();
    })
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}

// ---------- Busy deadline ----------
/**
 * Deadline for registering busy slots of week `ws`:
 * weekday `busyDeadlineWeekday` (0 = CN … 6 = T7) at `busyDeadlineHour`:00 of the PREVIOUS week.
 */
export function busyDeadline(ws: DateStr, settings: Pick<AppSettings, 'busyDeadlineWeekday' | 'busyDeadlineHour'>): Date {
  const prevMonday = addDaysStr(ws, -7);
  const offset = (((settings.busyDeadlineWeekday % 7) + 7) % 7 + 6) % 7; // days since Monday
  const hour = Math.min(23, Math.max(0, Math.floor(settings.busyDeadlineHour)));
  return new Date(fromLocalInput(addDaysStr(prevMonday, offset), `${String(hour).padStart(2, '0')}:00`));
}

export const isAfterDeadline = (
  ws: DateStr,
  settings: Pick<AppSettings, 'busyDeadlineWeekday' | 'busyDeadlineHour'>,
  now: Date = new Date(),
) => now.getTime() > busyDeadline(ws, settings).getTime();

// ---------- Busy slot helpers ----------
export interface SlotTime {
  startAt: string;
  endAt: string;
}

/** Concrete weekly occurrences: the given slot + (weeks-1) copies shifted by 7 days each. */
export function weeklyOccurrences(startAt: string, endAt: string, weeks: number): SlotTime[] {
  const n = Math.max(1, Math.floor(weeks));
  const s = new Date(startAt).getTime();
  const e = new Date(endAt).getTime();
  return Array.from({ length: n }, (_, k) => ({
    startAt: new Date(s + k * 7 * DAY_MS).toISOString(),
    endAt: new Date(e + k * 7 * DAY_MS).toISOString(),
  }));
}

export const recurrenceRuleFor = (weeks: number, uid: string) => `FREQ=WEEKLY;COUNT=${Math.max(1, Math.floor(weeks))};UID=${uid}`;

/** Parse COUNT from a recurrence rule (null if none). */
export function parseRecurrence(rule?: string | null): { count: number; uid: string } | null {
  if (!rule) return null;
  const count = /COUNT=(\d+)/.exec(rule)?.[1];
  const uid = /UID=([^;]+)/.exec(rule)?.[1] ?? rule;
  return { count: count ? Number(count) : 1, uid };
}

/** Slots overlapping the VN week. */
export function slotsInWeek<T extends SlotTime>(slots: T[], ws: DateStr): T[] {
  const { start, end } = weekRange(ws);
  return slots.filter((b) => new Date(b.startAt) < end && new Date(b.endAt) > start);
}

/**
 * Copy slots that START in week `fromWs` to the next week (+7 days), skipping exact duplicates already present.
 * Returns the new slot payloads (without ids).
 */
export function copyWeekSlots<T extends SlotTime & Pick<BusySlot, 'staffId' | 'kind' | 'reason'>>(
  source: T[],
  existing: (SlotTime & { staffId: ID })[],
  fromWs: DateStr,
): Pick<BusySlot, 'staffId' | 'startAt' | 'endAt' | 'kind' | 'reason'>[] {
  const { start, end } = weekRange(fromWs);
  const key = (s: { staffId: ID; startAt: string; endAt: string }) =>
    `${s.staffId}|${new Date(s.startAt).getTime()}|${new Date(s.endAt).getTime()}`;
  const have = new Set(existing.map(key));
  const out: Pick<BusySlot, 'staffId' | 'startAt' | 'endAt' | 'kind' | 'reason'>[] = [];
  for (const b of source) {
    const t = new Date(b.startAt);
    if (t < start || t >= end) continue;
    const next = {
      staffId: b.staffId,
      startAt: new Date(t.getTime() + 7 * DAY_MS).toISOString(),
      endAt: new Date(new Date(b.endAt).getTime() + 7 * DAY_MS).toISOString(),
      kind: b.kind,
      reason: b.reason ?? '',
    };
    if (have.has(key(next))) continue;
    have.add(key(next));
    out.push(next);
  }
  return out;
}

/** Portion of [startAt,endAt) that falls in VN local day `date`, in minutes from 00:00 (null if none). */
export function daySegment(startAt: string | Date, endAt: string | Date, date: DateStr): { startMin: number; endMin: number } | null {
  const { start, end } = dayRange(date);
  const s = Math.max(new Date(startAt).getTime(), start.getTime());
  const e = Math.min(new Date(endAt).getTime(), end.getTime());
  if (e <= s) return null;
  return { startMin: Math.round((s - start.getTime()) / 60_000), endMin: Math.round((e - start.getTime()) / 60_000) };
}

/** Busy slots of a staff overlapping a VN day. */
export const busyOnDay = (slots: BusySlot[], staffId: ID, date: DateStr) => {
  const { start, end } = dayRange(date);
  return slots
    .filter((b) => b.staffId === staffId && new Date(b.startAt) < end && new Date(b.endAt) > start)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
};

// ---------- Presence lookup ----------
export type PresenceState = 'online' | 'offline' | 'on_duty';
export interface PresenceRow {
  staff: Staff;
  state: PresenceState;
  busy?: BusySlot;
  matches: Match[];
}

/** Who is free / busy / on duty at instant `at`. On duty wins over busy. */
export function presenceAt(at: Date, ctx: Pick<BoardContext, 'matches' | 'assignments' | 'busySlots' | 'staff'>): PresenceRow[] {
  const t = at.getTime();
  const byId = new Map(ctx.matches.map((m) => [m.id, m]));
  return assignableStaff(ctx.staff).map((s) => {
    const duty = ctx.assignments
      .filter((a) => a.staffId === s.id && isActiveAssignment(a))
      .map((a) => byId.get(a.matchId))
      .filter((m): m is Match => {
        if (!m || !isActiveMatch(m)) return false;
        const iv = matchInterval(m);
        return iv.start.getTime() <= t && t < iv.end.getTime();
      });
    const busy = ctx.busySlots.find((b) => b.staffId === s.id && new Date(b.startAt).getTime() <= t && t < new Date(b.endAt).getTime());
    const state: PresenceState = duty.length ? 'on_duty' : busy ? 'offline' : 'online';
    return { staff: s, state, busy, matches: duty };
  });
}

// ---------- Candidates ----------
export interface Candidate {
  staff: Staff;
  result: ConflictResult;
  matches: number;
  hours: number;
}
/** green → amber → red/blocked, then fewer hours, then name. */
export const sortCandidates = <T extends Candidate>(list: T[]): T[] =>
  [...list].sort(
    (a, b) =>
      levelRank(a.result.level) - levelRank(b.result.level) ||
      a.hours - b.hours ||
      a.matches - b.matches ||
      a.staff.displayName.localeCompare(b.staff.displayName, 'vi'),
  );

// ---------- Draft / publish diff ----------
export interface WeekDiff {
  added: Assignment[];
  removed: Assignment[];
  lastPublication?: SchedulePublication;
}

/**
 * Draft vs published for a week:
 * - added   = draft assignments of matches in the week
 * - removed = cancelled/reassigned assignments changed after the last publication of that week (never-published drafts are deleted, not cancelled)
 */
export function computeWeekDiff(
  ws: DateStr,
  matches: Match[],
  assignments: Assignment[],
  publications: SchedulePublication[],
  /** assignment ids already handled elsewhere (e.g. applied shift swaps, notified directly) */
  excludeRemovedIds?: Set<ID>,
): WeekDiff {
  const ids = new Set(matchesInWeek(matches, ws).map((m) => m.id));
  const lastPublication = publications
    .filter((p) => p.weekStart === ws)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))[0];
  const since = lastPublication ? new Date(lastPublication.publishedAt).getTime() : -Infinity;
  const inWeek = assignments.filter((a) => ids.has(a.matchId));
  return {
    added: inWeek.filter((a) => a.status === 'draft'),
    removed: inWeek.filter(
      (a) => (a.status === 'cancelled' || a.status === 'reassigned') && new Date(a.updatedAt).getTime() > since && !excludeRemovedIds?.has(a.id),
    ),
    lastPublication,
  };
}

/** Assignment ids replaced through an approved shift swap (already notified, excluded from publish diff). */
export const swappedAssignmentIds = (reqs: { assignmentId: ID; status: string }[]) =>
  new Set(reqs.filter((r) => r.status === 'approved').map((r) => r.assignmentId));

// ---------- ICS ----------
export interface IcsEvent {
  uid: string;
  start: string;
  end: string;
  summary: string;
  description?: string;
  location?: string;
}

const icsDate = (d: string | Date) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Fold content lines to 75 octets-ish (by chars, safe for most clients). */
const fold = (line: string) => {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) parts.push((i ? ' ' : '') + line.slice(i, i + 73));
  return parts.join('\r\n');
};

export function buildICS(events: IcsEvent[], calName = 'TV360 Sports – Lịch trực', now: Date = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TV360//Sports Content Hub//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(calName)}`,
    'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}@tv360-sports-hub`,
      `DTSTAMP:${icsDate(now)}`,
      `DTSTART:${icsDate(e.start)}`,
      `DTEND:${icsDate(e.end)}`,
      `SUMMARY:${icsEscape(e.summary)}`,
    );
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
