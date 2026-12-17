/**
 * Pure conflict-detection module (spec 4.4). No store / React imports.
 */
import type {
  AppSettings,
  Assignment,
  AvailabilityConfirmation,
  BusySlot,
  ConflictCode,
  ConflictIssue,
  ConflictLevel,
  ID,
  Match,
  Newsletter,
  NewsletterTask,
  Staff,
} from '@/types';
import { concurrencyMessage, newsletterWindow, matchShifts, maxConcurrent, newsletterShifts, newsletterShiftsByStaff, type Shift } from './shifts';
import { formatVN, fromLocalInput, isNightMatch, matchHours, matchInterval, matchWeekRange, matchWeekStart, overlaps, weekStart } from './time';

export type { ConflictIssue, ConflictLevel, ConflictCode };

export interface ConflictResult {
  level: ConflictLevel;
  issues: ConflictIssue[];
}

export interface CheckAssignmentInput {
  match: Match;
  staff: Staff;
  allMatches: Match[];
  assignments: Assignment[];
  busySlots: BusySlot[];
  confirmations: AvailabilityConfirmation[];
  settings: Pick<AppSettings, 'maxParallelMatches' | 'minRestHours' | 'highWorkloadPct'>;
  /** ignore this assignment (e.g. when re-checking/moving an existing one) */
  excludeAssignmentId?: ID;
  /** role of the prospective assignment; when set, holding a DIFFERENT role in the same match is allowed. */
  roleId?: ID;
  /** all staff, used for team-average workload (rule E). Defaults to staff seen in assignments. */
  allStaff?: Staff[];
  /** allow-list of issue codes to report (default: all). Used by UIs that only surface some warnings. */
  rules?: ConflictCode[];
  /** short Vietnamese messages for parallel overload ("Trùng N trận cùng khung giờ") */
  compactMessages?: boolean;
  /** when BOTH newsletters and newsletterTasks are given, parallel check merges match + newsletter shifts */
  newsletters?: Newsletter[];
  newsletterTasks?: NewsletterTask[];
  /** newsletter shift length in minutes (settings.newsletter.shiftMinutes); default 60 */
  shiftMinutes?: number;
  /** precomputed newsletter shifts per staff (perf); when absent they are computed from newsletters/tasks */
  newsletterShiftsByStaff?: Map<ID, Shift[]>;
  /**
   * Level of PARALLEL_EXCEEDED. Default 'error'. May be a function of the structured
   * overlap counts (merged mode only; matches-only overlaps pass newsletters = 0).
   */
  parallelLevel?: ParallelLevel | ((counts: ParallelCounts) => ParallelLevel);
}

export type ParallelLevel = 'error' | 'warn';
export interface ParallelCounts { count: number; matches: number; newsletters: number }

/** Level for matches-only parallel overload (needs override). */
export const MATCH_PARALLEL_LEVEL: ParallelLevel = 'error';

/**
 * Shared by Matches, Board, My page, modals, swap and recheck so every surface yields the same level:
 * overlaps involving newsletters are only a warning; matches-only use MATCH_PARALLEL_LEVEL.
 */
export function parallelLevelFor(counts: { newsletters: number }): ParallelLevel {
  return counts.newsletters > 0 ? 'warn' : MATCH_PARALLEL_LEVEL;
}

/** Only the warnings surfaced in the Matches assignment UI. */
export const MATCH_UI_RULES: ConflictCode[] = ['PARALLEL_EXCEEDED', 'BUSY_OVERLAP', 'DUPLICATE_IN_MATCH', 'STAFF_INACTIVE'];

const RANK: Record<ConflictLevel, number> = { ok: 0, warn: 1, error: 2, blocked: 3 };
export const levelRank = (l: ConflictLevel) => RANK[l];
export const maxLevel = (levels: ConflictLevel[]): ConflictLevel =>
  levels.reduce<ConflictLevel>((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');

/** Assignment statuses that occupy the staff member. */
export const isActiveAssignment = (a: Assignment) => a.status !== 'cancelled' && a.status !== 'reassigned';
/** Match statuses that still require duty. */
export const isActiveMatch = (m: Match) => m.status !== 'cancelled' && m.status !== 'postponed';

const fmtRange = (s: Date | string, e: Date | string) => `${formatVN(s, 'HH:mm dd/MM')}–${formatVN(e, 'HH:mm dd/MM')}`;

/** First overlapping shift, preferring a match (so refId points at a match id when one exists). */
function pickHit(shifts: Shift[], start: number, end: number): Shift | undefined {
  const hits = shifts.filter((s) => s.start < end && s.end > start);
  return hits.find((s) => s.kind === 'match') ?? hits[0];
}

function resolveParallelLevel(opt: CheckAssignmentInput['parallelLevel'], counts: ParallelCounts): ParallelLevel {
  if (typeof opt === 'function') return opt(counts);
  return opt ?? 'error';
}

export function checkAssignment(input: CheckAssignmentInput): ConflictResult {
  const { match, staff, allMatches, assignments, busySlots, confirmations, settings, excludeAssignmentId } = input;
  const issues: ConflictIssue[] = [];
  const iv = matchInterval(match);
  const matchById = new Map(allMatches.map((m) => [m.id, m]));
  matchById.set(match.id, match);

  const mine = assignments.filter(
    (a) => a.staffId === staff.id && a.id !== excludeAssignmentId && isActiveAssignment(a),
  );

  if (staff.status !== 'active') {
    issues.push({ code: 'STAFF_INACTIVE', level: 'warn', message: `${staff.displayName} không ở trạng thái đang làm` });
  }

  // C. duplicate in same match
  const dup = mine.find((a) => a.matchId === match.id && (input.roleId === undefined || a.roleId === input.roleId));
  if (dup) {
    issues.push({ code: 'DUPLICATE_IN_MATCH', level: 'blocked', message: `${staff.displayName} đã được phân công${input.roleId === undefined ? '' : ' cùng vai trò'} trong trận này`, refId: dup.id });
  }

  // A. busy overlap
  for (const b of busySlots) {
    if (b.staffId !== staff.id) continue;
    if (overlaps(iv.start, iv.end, b.startAt, b.endAt)) {
      issues.push({
        code: 'BUSY_OVERLAP',
        level: 'error',
        message: `Trùng lịch bận ${fmtRange(b.startAt, b.endAt)}${b.reason ? ` (${b.reason})` : ''}`,
        refId: b.id,
      });
    }
  }

  // B. overlapping assignments
  const otherMatches = mine
    .filter((a) => a.matchId !== match.id)
    .map((a) => matchById.get(a.matchId))
    .filter((m): m is Match => !!m && isActiveMatch(m));
  const overlapping = otherMatches.filter((m) => {
    const o = matchInterval(m);
    return overlaps(iv.start, iv.end, o.start, o.end);
  });
  const nlMap =
    input.newsletters && input.newsletterTasks
      ? (input.newsletterShiftsByStaff ?? newsletterShiftsByStaff(input.newsletters, input.newsletterTasks, { shiftMinutes: input.shiftMinutes }))
      : undefined;
  if (input.newsletters && input.newsletterTasks) {
    const mineShifts = [
      ...matchShifts(allMatches, mine.filter((a) => a.matchId !== match.id)),
      ...(nlMap?.get(staff.id) ?? []),
    ];
    const c = maxConcurrent(mineShifts, { start: iv.start, end: iv.end, kind: 'match' });
    if (c.count > 1) {
      const hit = pickHit(mineShifts, iv.start.getTime(), iv.end.getTime());
      if (c.count <= settings.maxParallelMatches) {
        issues.push({ code: 'PARALLEL_OK', level: 'warn', message: `Trực song song ${c.count} việc`, refId: hit?.refId });
      } else {
        const counts: ParallelCounts = { count: c.count, matches: c.matches, newsletters: c.newsletters };
        issues.push({ code: 'PARALLEL_EXCEEDED', level: resolveParallelLevel(input.parallelLevel, counts), message: concurrencyMessage(c), refId: hit?.refId, details: counts });
      }
    }
  } else if (overlapping.length > 0) {
    const total = overlapping.length + 1;
    const names = overlapping.map((m) => m.title).join(', ');
    if (total <= settings.maxParallelMatches) {
      issues.push({ code: 'PARALLEL_OK', level: 'warn', message: `Trực song song ${total} trận (${names})`, refId: overlapping[0].id });
    } else {
      const counts: ParallelCounts = { count: total, matches: total, newsletters: 0 };
      issues.push({
        code: 'PARALLEL_EXCEEDED',
        level: resolveParallelLevel(input.parallelLevel, counts),
        details: counts,
        message: input.compactMessages
          ? `Trùng ${total} trận cùng khung giờ`
          : `Trùng ca trực: ${total} trận cùng lúc, vượt giới hạn ${settings.maxParallelMatches} (${names})`,
        refId: overlapping[0].id,
      });
    }
  }

  // D. unconfirmed week (duty week: Monday-night matches count in the previous week)
  const ws = matchWeekStart(match.startAt);
  if (!confirmations.some((c) => c.staffId === staff.id && c.weekStart === ws)) {
    issues.push({ code: 'UNCONFIRMED_WEEK', level: 'warn', message: `Chưa xác nhận lịch bận tuần ${formatVN(ws + 'T12:00:00+07:00', 'dd/MM')}` });
  }

  // E. workload
  const alreadyIn = mine.some((a) => a.matchId === match.id);
  const extra: WorkloadExtra | undefined =
    input.newsletters && input.newsletterTasks
      ? { newsletters: input.newsletters, newsletterTasks: input.newsletterTasks, shiftMinutes: input.shiftMinutes, newsletterShiftsByStaff: nlMap }
      : undefined;
  const wl = extra ? staffWorkload(staff.id, ws, allMatches, assignments, excludeAssignmentId, extra) : staffWorkload(staff.id, ws, allMatches, assignments, excludeAssignmentId);
  const myCount = wl.matches + (alreadyIn ? 0 : 1);
  const baseHours: number = (wl as Partial<WorkloadWithNewsletters> & Workload).totalHours ?? wl.hours;
  const myHours = baseHours + (alreadyIn ? 0 : matchHours(match));
  if (myCount > staff.maxMatchesPerWeek) {
    issues.push({ code: 'OVER_MAX_MATCHES', level: 'warn', message: `Vượt số trận tối đa/tuần (${myCount}/${staff.maxMatchesPerWeek})` });
  }
  const teamIds = new Set<ID>(
    input.allStaff
      ? input.allStaff.filter((s) => s.status === 'active' && s.systemRole !== 'viewer').map((s) => s.id)
      : assignments.filter(isActiveAssignment).map((a) => a.staffId),
  );
  teamIds.add(staff.id);
  const teamHours = [...teamIds].map((id) =>
    id === staff.id
      ? myHours
      : extra
        ? staffWorkload(id, ws, allMatches, assignments, excludeAssignmentId, extra).totalHours
        : staffWorkload(id, ws, allMatches, assignments, excludeAssignmentId).hours,
  );
  const avg = teamHours.reduce((a, b) => a + b, 0) / teamHours.length;
  if (teamHours.length > 1 && avg > 0 && myHours > avg * (1 + settings.highWorkloadPct / 100)) {
    issues.push({
      code: 'HIGH_WORKLOAD',
      level: 'warn',
      message: `Số giờ trực ${myHours.toFixed(1)}h cao hơn trung bình team (${avg.toFixed(1)}h) trên ${settings.highWorkloadPct}%`,
    });
  }

  // F. rest between shifts
  if (settings.minRestHours > 0) {
    const minMs = settings.minRestHours * 3_600_000;
    for (const m of otherMatches) {
      const o = matchInterval(m);
      if (overlaps(iv.start, iv.end, o.start, o.end)) continue;
      const gap = o.start >= iv.end ? o.start.getTime() - iv.end.getTime() : iv.start.getTime() - o.end.getTime();
      if (gap < minMs) {
        issues.push({
          code: 'SHORT_REST',
          level: 'warn',
          message: `Nghỉ giữa 2 ca chỉ ${(gap / 3_600_000).toFixed(1)}h (< ${settings.minRestHours}h) với ${m.title}`,
          refId: m.id,
        });
      }
    }
  }

  const kept = input.rules ? issues.filter((i) => input.rules!.includes(i.code)) : issues;
  return { level: maxLevel(kept.map((i) => i.level)), issues: kept };
}

export interface WorkloadExtra {
  newsletters: Newsletter[];
  newsletterTasks: NewsletterTask[];
  /** default 60 */
  shiftMinutes?: number;
  /** precomputed shifts per staff (perf) */
  newsletterShiftsByStaff?: Map<ID, Shift[]>;
}

export interface Workload {
  /** match-only */
  matches: number;
  /** match-only hours */
  hours: number;
  nightMatches: number;
  highPriority: number;
}

/** Returned when `extra` is passed to staffWorkload. */
export interface WorkloadWithNewsletters extends Workload {
  newsletterShifts: number;
  newsletterHours: number;
  /** matches + newsletter shifts */
  totalShifts: number;
  totalHours: number;
}

/** Workload of a staff member in the VN week starting at `weekStartStr` ('yyyy-MM-dd' Monday, or any ISO inside the week). */
export function staffWorkload(staffId: ID, weekStartStr: string, allMatches: Match[], assignments: Assignment[], excludeAssignmentId: ID | undefined, extra: WorkloadExtra): WorkloadWithNewsletters;
export function staffWorkload(staffId: ID, weekStartStr: string, allMatches: Match[], assignments: Assignment[], excludeAssignmentId?: ID): Workload;
export function staffWorkload(
  staffId: ID,
  weekStartStr: string,
  allMatches: Match[],
  assignments: Assignment[],
  excludeAssignmentId?: ID,
  extra?: WorkloadExtra,
): Workload | WorkloadWithNewsletters {
  const ws = /^\d{4}-\d{2}-\d{2}$/.test(weekStartStr) ? weekStart(weekStartStr) : matchWeekStart(weekStartStr);
  const { start, end } = matchWeekRange(ws);
  const byId = new Map(allMatches.map((m) => [m.id, m]));
  const seen = new Set<ID>();
  const res: WorkloadWithNewsletters = { matches: 0, hours: 0, nightMatches: 0, highPriority: 0, newsletterShifts: 0, newsletterHours: 0, totalShifts: 0, totalHours: 0 };
  for (const a of assignments) {
    if (a.staffId !== staffId || a.id === excludeAssignmentId || !isActiveAssignment(a) || seen.has(a.matchId)) continue;
    const m = byId.get(a.matchId);
    if (!m || !isActiveMatch(m)) continue;
    const t = new Date(m.startAt);
    if (t < start || t >= end) continue;
    seen.add(m.id);
    res.matches++;
    res.hours += matchHours(m);
    if (isNightMatch(m.startAt)) res.nightMatches++;
    if (m.priority !== 'normal') res.highPriority++;
  }
  if (extra) {
    const mineNl = extra.newsletterShiftsByStaff?.get(staffId) ?? newsletterShifts(extra.newsletters, extra.newsletterTasks, { shiftMinutes: extra.shiftMinutes }).filter((x) => x.staffId === staffId);
    for (const s of mineNl) {
      if (s.end < start.getTime() || s.end >= end.getTime()) continue;
      res.newsletterShifts++;
      res.newsletterHours += (s.end - s.start) / 3_600_000;
    }
  }
  if (!extra) return { matches: res.matches, hours: res.hours, nightMatches: res.nightMatches, highPriority: res.highPriority };
  res.totalShifts = res.matches + res.newsletterShifts;
  res.totalHours = res.hours + res.newsletterHours;
  return res;
}

// ---------- Override ----------
export interface OverrideDecision {
  allowed: boolean;
  /** true when level is 'error' (needs manager override + reason) */
  requiresOverride: boolean;
  message?: string;
}

/**
 * Decide whether an assignment may be saved.
 * - blocked: never allowed
 * - error: allowed only if `canOverride` and non-empty `reason`
 * - ok/warn: allowed
 */
export function evaluateOverride(result: ConflictResult, reason: string | undefined | null, canOverride = true): OverrideDecision {
  if (result.level === 'blocked') return { allowed: false, requiresOverride: false, message: 'Không thể phân công: ' + result.issues.find((i) => i.level === 'blocked')?.message };
  if (result.level !== 'error') return { allowed: true, requiresOverride: false };
  if (!canOverride) return { allowed: false, requiresOverride: true, message: 'Chỉ Manager/Admin được ghi đè xung đột' };
  if (!reason || !reason.trim()) return { allowed: false, requiresOverride: true, message: 'Bắt buộc nhập lý do ghi đè' };
  return { allowed: true, requiresOverride: true };
}

/** Fields to store on the Assignment from a check result (+ optional override). */
export function conflictFields(result: ConflictResult, override?: { reason: string; by: ID }) {
  return {
    hasConflict: result.level === 'error' || result.level === 'blocked',
    conflictDetails: result.issues.length ? result.issues : null,
    overrideReason: result.level === 'error' && override ? override.reason.trim() : null,
    overriddenBy: result.level === 'error' && override ? override.by : null,
  };
}

// ---------- Suggestions ----------
export interface SuggestInput {
  /** matches to fill */
  targets: Match[];
  staff: Staff[];
  allMatches: Match[];
  assignments: Assignment[];
  busySlots: BusySlot[];
  confirmations: AvailabilityConfirmation[];
  settings: Pick<AppSettings, 'maxParallelMatches' | 'minRestHours' | 'highWorkloadPct'>;
  /** allow candidates with (non-parallel) warnings when no clean candidate exists. Default true */
  allowWarn?: boolean;
  /** when both given, parallel check/workload include newsletter shifts and ranking uses totalHours */
  newsletters?: Newsletter[];
  newsletterTasks?: NewsletterTask[];
  shiftMinutes?: number;
  newsletterShiftsByStaff?: Map<ID, Shift[]>;
  parallelLevel?: CheckAssignmentInput['parallelLevel'];
}

export interface Suggestion {
  matchId: ID;
  staffId: ID;
  level: ConflictLevel;
  issues: ConflictIssue[];
  reason: string;
}

/**
 * Greedy suggester (never saves). For each target (by start time) fills up to `requiredStaff`:
 * prefers no-warning candidates, grouping same-slot matches (parallel), preferred competition,
 * then fewest hours / matches this week.
 */
export function suggestAssignments(input: SuggestInput): Suggestion[] {
  const { staff, allMatches, busySlots, confirmations, settings, allowWarn = true } = input;
  const working: Assignment[] = [...input.assignments];
  const out: Suggestion[] = [];
  const pool = staff.filter((s) => s.status === 'active' && s.systemRole !== 'viewer');
  const targets = [...input.targets].filter(isActiveMatch).sort((a, b) => a.startAt.localeCompare(b.startAt));
  const byId = new Map(allMatches.map((m) => [m.id, m]));
  const nlByStaff =
    input.newsletters && input.newsletterTasks
      ? (input.newsletterShiftsByStaff ?? newsletterShiftsByStaff(input.newsletters, input.newsletterTasks, { shiftMinutes: input.shiftMinutes }))
      : undefined;
  const extra: WorkloadExtra | undefined =
    input.newsletters && input.newsletterTasks
      ? { newsletters: input.newsletters, newsletterTasks: input.newsletterTasks, shiftMinutes: input.shiftMinutes, newsletterShiftsByStaff: nlByStaff }
      : undefined;
  let seq = 0;

  for (const match of targets) {
    const have = working.filter((a) => a.matchId === match.id && isActiveAssignment(a)).length;
    let need = Math.max(0, (match.requiredStaff || 1) - have);
    while (need > 0) {
      const ws = matchWeekStart(match.startAt);
      const scored = pool
        .map((s) => {
          const r = checkAssignment({
            match, staff: s, allMatches, assignments: working, busySlots, confirmations, settings, allStaff: staff,
            newsletters: input.newsletters, newsletterTasks: input.newsletterTasks, shiftMinutes: input.shiftMinutes,
            newsletterShiftsByStaff: nlByStaff, parallelLevel: input.parallelLevel,
          });
          const otherWarn = r.issues.some((i) => i.level === 'warn' && i.code !== 'PARALLEL_OK');
          const parallel = r.issues.some((i) => i.code === 'PARALLEL_OK');
          const preferred = s.preferredCompetitionIds?.includes(match.competitionId) ?? false;
          const wl = extra ? staffWorkload(s.id, ws, allMatches, working, undefined, extra) : { ...staffWorkload(s.id, ws, allMatches, working), newsletterShifts: 0, newsletterHours: 0, totalShifts: 0, totalHours: 0 };
          return { s, r, otherWarn, parallel, preferred, wl };
        })
        .filter((c) => c.r.level === 'ok' || (c.r.level === 'warn' && (allowWarn || !c.otherWarn)))
        .sort(
          (a, b) =>
            Number(a.otherWarn) - Number(b.otherWarn) ||
            Number(b.parallel) - Number(a.parallel) ||
            Number(b.preferred) - Number(a.preferred) ||
            (extra ? a.wl.totalHours - b.wl.totalHours : a.wl.hours - b.wl.hours) ||
            (extra ? a.wl.totalShifts - b.wl.totalShifts : a.wl.matches - b.wl.matches),
        );
      const best = scored[0];
      if (!best) break;
      const reasons = [
        best.parallel && 'gom trực song song',
        best.preferred && 'thường phụ trách giải',
        extra
          ? `${best.wl.matches} trận + ${best.wl.newsletterShifts} bản tin / ${best.wl.totalHours.toFixed(1)}h tuần này`
          : `${best.wl.matches} trận / ${best.wl.hours.toFixed(1)}h tuần này`,
      ].filter(Boolean);
      out.push({ matchId: match.id, staffId: best.s.id, level: best.r.level, issues: best.r.issues, reason: reasons.join(', ') });
      const now = new Date().toISOString();
      working.push({
        id: `suggest-${seq++}`,
        matchId: match.id,
        staffId: best.s.id,
        roleId: '',
        status: 'draft',
        hasConflict: false,
        createdAt: now,
        updatedAt: now,
      });
      if (!byId.has(match.id)) byId.set(match.id, match);
      need--;
    }
  }
  return out;
}

export interface CheckStaffSlotInput {
  staffId: ID;
  /** prospective newsletter interval; ignored for the overlap check when `newsletter` is given */
  interval: { start: Date; end: Date };
  /** newsletter being assigned: its candidate window is newsletterWindow(newsletter, shiftMinutes) */
  newsletter?: Pick<Newsletter, 'date' | 'time'>;
  busySlots: BusySlot[];
  newsletters: Newsletter[];
  tasks: NewsletterTask[];
  /** newsletter being edited (ignored when scanning other newsletters) */
  excludeId?: ID;
  /** duration of other newsletters in minutes (settings.newsletter.durationMin); default 60 */
  durationMin?: number;
  /** when `matches` is given, overlap is evaluated on merged match+newsletter shifts (PARALLEL_EXCEEDED) */
  matches?: Match[];
  assignments?: Assignment[];
  /** default 2 */
  maxParallelMatches?: number;
  /** newsletter shift length (settings.newsletter.shiftMinutes); default 60 */
  shiftMinutes?: number;
}

/** Warning-level checks for assigning a staff member to a newsletter slot. Pure. */
export function checkStaffSlot(input: CheckStaffSlotInput): ConflictIssue[] {
  const { staffId, busySlots, newsletters, tasks, excludeId, durationMin = 60 } = input;
  const interval = input.interval;
  const slot = input.newsletter ? newsletterWindow(input.newsletter, input.shiftMinutes) : interval;
  const issues: ConflictIssue[] = [];
  for (const b of busySlots) {
    if (b.staffId === staffId && overlaps(interval.start, interval.end, b.startAt, b.endAt)) {
      issues.push({
        code: 'BUSY_OVERLAP',
        level: 'warn',
        message: `Người này bận ${fmtRange(b.startAt, b.endAt)}`,
        refId: b.id,
      });
    }
  }
  if (input.matches) {
    const maxParallel = input.maxParallelMatches ?? 2;
    const shifts = [
      ...matchShifts(input.matches, (input.assignments ?? []).filter((a) => a.staffId === staffId)),
      ...newsletterShifts(
        newsletters.filter((n) => n.id !== excludeId),
        tasks.filter((t) => t.staffId === staffId),
        { shiftMinutes: input.shiftMinutes },
      ),
    ];
    const c = maxConcurrent(shifts, { start: slot.start, end: slot.end, kind: 'newsletter' });
    if (c.count > maxParallel) {
      const hit = pickHit(shifts, slot.start.getTime(), slot.end.getTime());
      issues.push({ code: 'PARALLEL_EXCEEDED', level: 'warn', message: concurrencyMessage(c), refId: hit?.refId });
    }
    return issues;
  }
  const mine = new Set(tasks.filter((t) => t.staffId === staffId).map((t) => t.newsletterId));
  for (const n of newsletters) {
    if (n.id === excludeId || !mine.has(n.id)) continue;
    const start = new Date(fromLocalInput(n.date, n.time));
    const end = new Date(start.getTime() + durationMin * 60_000);
    if (overlaps(interval.start, interval.end, start, end)) {
      issues.push({
        code: 'NEWSLETTER_OVERLAP',
        level: 'warn',
        message: `Đã phụ trách bản tin khác lúc ${n.time} ${formatVN(start, 'dd/MM')}`,
        refId: n.id,
      });
    }
  }
  return issues;
}
