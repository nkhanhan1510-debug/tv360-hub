/**
 * Pure aggregation helpers for Reports (spec 7.2) and Dashboard (7.1).
 * No React / store imports — everything takes plain arrays.
 */
import type {
  Assignment,
  BroadcastChannel,
  Competition,
  ID,
  Match,
  Newsletter,
  NewsletterTask,
  PublishingRecord,
  ShiftSwapRequest,
  SocialPlatform,
  Sport,
  Staff,
  Task,
  TaskType,
} from '@/types';
import { isActiveAssignment, isActiveMatch } from '@/lib/conflicts';
import { newsletterShifts } from '@/lib/shifts';
import { isNightMatch, matchHours } from '@/lib/time';

export interface Range {
  start: Date;
  end: Date;
}

const t = (d: string | Date | null | undefined) => (d ? new Date(d).getTime() : NaN);
export const inRange = (d: string | Date | null | undefined, r: Range) => {
  const x = t(d);
  return !isNaN(x) && x >= r.start.getTime() && x < r.end.getTime();
};
export const round1 = (n: number) => Math.round(n * 10) / 10;

/** Active (not cancelled/postponed) matches starting inside range, sorted by start. */
export function matchesInRange(matches: Match[], r: Range): Match[] {
  return matches.filter((m) => isActiveMatch(m) && inRange(m.startAt, r)).sort((a, b) => t(a.startAt) - t(b.startAt));
}

/** matchId -> distinct staff ids of active assignments. */
export function staffByMatch(assignments: Assignment[]): Map<ID, ID[]> {
  const map = new Map<ID, ID[]>();
  for (const a of assignments) {
    if (!isActiveAssignment(a)) continue;
    const list = map.get(a.matchId) ?? [];
    if (!list.includes(a.staffId)) list.push(a.staffId);
    map.set(a.matchId, list);
  }
  return map;
}

// ---------- Match coverage flags (dashboard stat cards) ----------
export interface CoverageStats {
  total: number;
  unassigned: number;
  understaffed: number;
  conflict: number;
  overridden: number;
}

export function coverageStats(matches: Match[], assignments: Assignment[]): CoverageStats {
  const byMatch = staffByMatch(assignments);
  const conflictIds = new Set<ID>();
  const overrideIds = new Set<ID>();
  for (const a of assignments) {
    if (!isActiveAssignment(a)) continue;
    if (a.hasConflict) conflictIds.add(a.matchId);
    if (a.overrideReason) overrideIds.add(a.matchId);
  }
  const res: CoverageStats = { total: 0, unassigned: 0, understaffed: 0, conflict: 0, overridden: 0 };
  for (const m of matches) {
    if (!isActiveMatch(m)) continue;
    res.total++;
    const n = byMatch.get(m.id)?.length ?? 0;
    if (n === 0) res.unassigned++;
    else if (n < (m.requiredStaff || 1)) res.understaffed++;
    if (conflictIds.has(m.id)) res.conflict++;
    if (overrideIds.has(m.id)) res.overridden++;
  }
  return res;
}

// ---------- Staff workload ----------
export interface StaffStat {
  staffId: ID;
  name: string;
  color: string;
  matches: number;
  hours: number;
  nightMatches: number;
  highPriority: number;
  maxPerWeek: number;
  /** newsletter shifts in range (0 when newsletters not passed) */
  newsletterShifts: number;
  newsletterHours: number;
  /** matches + newsletter shifts */
  totalShifts: number;
  totalHours: number;
}

export interface NewsletterStatsInput {
  newsletters?: Newsletter[];
  newsletterTasks?: NewsletterTask[];
  /** default 60 */
  shiftMinutes?: number;
}

/**
 * Matches/hours per staff over range (only active assignments on active matches). Includes all given staff (0 if none).
 * Optional `nl` adds newsletter shifts (a shift belongs to the range when its newsletter time falls inside it).
 */
export function staffStats(
  staff: Staff[],
  matches: Match[],
  assignments: Assignment[],
  r: Range,
  nl: NewsletterStatsInput = {},
): StaffStat[] {
  const ms = new Map(matchesInRange(matches, r).map((m) => [m.id, m]));
  const rows = new Map<ID, StaffStat>(
    staff.map((s) => [
      s.id,
      { staffId: s.id, name: s.displayName, color: s.color, matches: 0, hours: 0, nightMatches: 0, highPriority: 0, maxPerWeek: s.maxMatchesPerWeek, newsletterShifts: 0, newsletterHours: 0, totalShifts: 0, totalHours: 0 },
    ]),
  );
  const seen = new Set<string>();
  for (const a of assignments) {
    if (!isActiveAssignment(a)) continue;
    const m = ms.get(a.matchId);
    const row = rows.get(a.staffId);
    const key = `${a.staffId}|${a.matchId}`;
    if (!m || !row || seen.has(key)) continue;
    seen.add(key);
    row.matches++;
    row.hours += matchHours(m);
    if (isNightMatch(m.startAt)) row.nightMatches++;
    if (m.priority !== 'normal') row.highPriority++;
  }
  if (nl.newsletters && nl.newsletterTasks) {
    for (const s of newsletterShifts(nl.newsletters, nl.newsletterTasks, { shiftMinutes: nl.shiftMinutes })) {
      const row = rows.get(s.staffId);
      if (!row || !inRange(new Date(s.end), r)) continue;
      row.newsletterShifts++;
      row.newsletterHours += (s.end - s.start) / 3_600_000;
    }
  }
  return [...rows.values()].map((r2) => ({
    ...r2,
    hours: round1(r2.hours),
    newsletterHours: round1(r2.newsletterHours),
    totalShifts: r2.matches + r2.newsletterShifts,
    totalHours: round1(r2.hours + r2.newsletterHours),
  }));
}

export interface TeamTotals {
  people: number;
  matches: number;
  newsletterShifts: number;
  totalShifts: number;
  totalHours: number;
  avgShifts: number;
  avgHours: number;
}

/** Team totals / per-person averages on totals (matches + newsletters). */
export function teamTotals(stats: StaffStat[]): TeamTotals {
  const n = stats.length;
  const sum = (f: (s: StaffStat) => number) => stats.reduce((a, s) => a + f(s), 0);
  const totalShifts = sum((s) => s.totalShifts);
  const totalHours = round1(sum((s) => s.totalHours));
  return {
    people: n,
    matches: sum((s) => s.matches),
    newsletterShifts: sum((s) => s.newsletterShifts),
    totalShifts,
    totalHours,
    avgShifts: n ? round1(totalShifts / n) : 0,
    avgHours: n ? round1(totalHours / n) : 0,
  };
}

export interface Balance {
  mean: number;
  std: number;
  min: number;
  max: number;
  spread: number;
  /** coefficient of variation in % (std / mean) */
  cv: number;
}

/** Population mean / standard deviation / min / max of values. */
export function balance(values: number[]): Balance {
  if (!values.length) return { mean: 0, std: 0, min: 0, max: 0, spread: 0, cv: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return { mean: round1(mean), std: round1(std), min, max, spread: round1(max - min), cv: mean ? Math.round((std / mean) * 100) : 0 };
}

// ---------- Matches by dimension ----------
export interface CountRow {
  id: ID;
  name: string;
  color?: string;
  count: number;
  hours: number;
}

function sortCounts(map: Map<ID, CountRow>) {
  return [...map.values()].filter((r) => r.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function matchesByCompetition(matches: Match[], competitions: Competition[], r: Range): CountRow[] {
  const comp = new Map(competitions.map((c) => [c.id, c]));
  const map = new Map<ID, CountRow>();
  for (const m of matchesInRange(matches, r)) {
    const c = comp.get(m.competitionId);
    const row = map.get(m.competitionId) ?? { id: m.competitionId, name: c ? c.shortName || c.name : '(Không rõ)', color: c?.primaryColor, count: 0, hours: 0 };
    row.count++;
    row.hours = round1(row.hours + matchHours(m));
    map.set(m.competitionId, row);
  }
  return sortCounts(map);
}

export function matchesBySport(matches: Match[], competitions: Competition[], sports: Sport[], r: Range): CountRow[] {
  const comp = new Map(competitions.map((c) => [c.id, c]));
  const sp = new Map(sports.map((s) => [s.id, s]));
  const map = new Map<ID, CountRow>();
  for (const m of matchesInRange(matches, r)) {
    const sid = comp.get(m.competitionId)?.sportId ?? '_';
    const row = map.get(sid) ?? { id: sid, name: sp.get(sid)?.name ?? '(Không rõ)', count: 0, hours: 0 };
    row.count++;
    row.hours = round1(row.hours + matchHours(m));
    map.set(sid, row);
  }
  return sortCounts(map);
}

/** A match broadcast on N channels counts once per channel; matches without channel go to "(Chưa có kênh)". */
export function matchesByChannel(matches: Match[], channels: BroadcastChannel[], r: Range): CountRow[] {
  const ch = new Map(channels.map((c) => [c.id, c]));
  const map = new Map<ID, CountRow>();
  for (const m of matchesInRange(matches, r)) {
    const ids = m.channelIds?.length ? m.channelIds : ['_'];
    for (const cid of ids) {
      const row = map.get(cid) ?? { id: cid, name: cid === '_' ? '(Chưa có kênh)' : (ch.get(cid)?.name ?? '(Không rõ)'), count: 0, hours: 0 };
      row.count++;
      row.hours = round1(row.hours + matchHours(m));
      map.set(cid, row);
    }
  }
  return sortCounts(map);
}

// ---------- Tasks ----------
export const isTaskClosed = (s: Task['status']) => s === 'done' || s === 'skipped';

/** Open task with deadline already passed. */
export const isTaskOverdue = (task: Task, now: Date) => !isTaskClosed(task.status) && !!task.deadlineAt && t(task.deadlineAt) < now.getTime();

/** Tasks belonging to range: by deadline, or createdAt when no deadline. */
export const tasksInRange = (tasks: Task[], r: Range) => tasks.filter((x) => inRange(x.deadlineAt || x.createdAt, r));

export interface TaskStatRow {
  id: ID;
  name: string;
  total: number;
  done: number;
  open: number;
  skipped: number;
  overdue: number;
  /** done with deadline, finished (updatedAt) before or at deadline */
  onTime: number;
  late: number;
  /** % onTime / (onTime + late), null if no data */
  onTimeRate: number | null;
}

/**
 * Task completion stats grouped by assignee or task type.
 * Completion time is approximated by `updatedAt` of a done task (no completedAt field in the model).
 */
export function taskStats(
  tasks: Task[],
  r: Range,
  now: Date,
  groupBy: 'assignee' | 'type',
  names: Map<ID, string>,
): TaskStatRow[] {
  const map = new Map<ID, TaskStatRow>();
  for (const x of tasksInRange(tasks, r)) {
    const key = (groupBy === 'assignee' ? x.assigneeId : x.taskTypeId) || '_';
    const row =
      map.get(key) ??
      ({
        id: key,
        name: key === '_' ? (groupBy === 'assignee' ? '(Chưa giao)' : '(Khác)') : (names.get(key) ?? '(Không rõ)'),
        total: 0,
        done: 0,
        open: 0,
        skipped: 0,
        overdue: 0,
        onTime: 0,
        late: 0,
        onTimeRate: null,
      } as TaskStatRow);
    row.total++;
    if (x.status === 'done') {
      row.done++;
      if (x.deadlineAt) {
        if (t(x.updatedAt) <= t(x.deadlineAt)) row.onTime++;
        else row.late++;
      }
    } else if (x.status === 'skipped') row.skipped++;
    else {
      row.open++;
      if (isTaskOverdue(x, now)) row.overdue++;
    }
    map.set(key, row);
  }
  return [...map.values()]
    .map((row) => ({ ...row, onTimeRate: row.onTime + row.late ? Math.round((row.onTime / (row.onTime + row.late)) * 100) : null }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export const taskTypeNames = (types: TaskType[]) => new Map(types.map((x) => [x.id, x.name]));
export const staffNames = (staff: Staff[]) => new Map(staff.map((x) => [x.id, x.displayName]));

// ---------- Publishing ----------
export interface PlatformRow {
  id: ID;
  name: string;
  published: number;
  scheduled: number;
  error: number;
}

/** Published (publishedAt in range), scheduled (scheduledAt in range, not yet published) and errors per platform. */
export function publishingByPlatform(records: PublishingRecord[], platforms: SocialPlatform[], r: Range): PlatformRow[] {
  const pl = new Map(platforms.map((p) => [p.id, p.name]));
  const map = new Map<ID, PlatformRow>();
  const row = (id: ID) => {
    const x = map.get(id) ?? { id, name: id === '_' ? '(Không rõ nền tảng)' : (pl.get(id) ?? '(Không rõ)'), published: 0, scheduled: 0, error: 0 };
    map.set(id, x);
    return x;
  };
  for (const p of records) {
    const id = p.platformId || '_';
    if (p.status === 'published' && inRange(p.publishedAt || p.scheduledAt || p.updatedAt, r)) row(id).published++;
    else if (p.status === 'scheduled' && inRange(p.scheduledAt, r)) row(id).scheduled++;
    else if (p.status === 'error' && inRange(p.scheduledAt || p.updatedAt, r)) row(id).error++;
  }
  return [...map.values()].sort((a, b) => b.published - a.published || a.name.localeCompare(b.name));
}

// ---------- Conflicts / overrides / swaps ----------
export interface EventCounts {
  conflicts: number;
  overrides: number;
  swapsTotal: number;
  swapsApproved: number;
  swapsRejected: number;
  swapsPending: number;
}

/** Conflicting / overridden active assignments on matches in range; swap requests created in range. */
export function eventCounts(matches: Match[], assignments: Assignment[], swaps: ShiftSwapRequest[], r: Range): EventCounts {
  const ids = new Set(matchesInRange(matches, r).map((m) => m.id));
  const res: EventCounts = { conflicts: 0, overrides: 0, swapsTotal: 0, swapsApproved: 0, swapsRejected: 0, swapsPending: 0 };
  for (const a of assignments) {
    if (!isActiveAssignment(a) || !ids.has(a.matchId)) continue;
    if (a.hasConflict) res.conflicts++;
    if (a.overrideReason) res.overrides++;
  }
  for (const s of swaps) {
    if (!inRange(s.createdAt, r)) continue;
    res.swapsTotal++;
    if (s.status === 'approved') res.swapsApproved++;
    else if (s.status === 'rejected' || s.status === 'cancelled') res.swapsRejected++;
    else res.swapsPending++;
  }
  return res;
}

// ---------- Night shifts ----------
export interface NightShift {
  staffId: ID;
  matchId: ID;
  startAt: string;
  title: string;
  hours: number;
}

export interface NightRow {
  staffId: ID;
  name: string;
  count: number;
  hours: number;
  shifts: NightShift[];
}

/** Night matches (local start 00:00–05:59) per staff, for allowance calculation. Only staff with ≥1 night shift. */
export function nightShifts(staff: Staff[], matches: Match[], assignments: Assignment[], r: Range): NightRow[] {
  const ms = new Map(matchesInRange(matches, r).filter((m) => isNightMatch(m.startAt)).map((m) => [m.id, m]));
  const st = new Map(staff.map((s) => [s.id, s]));
  const map = new Map<ID, NightRow>();
  const seen = new Set<string>();
  for (const a of assignments) {
    if (!isActiveAssignment(a)) continue;
    const m = ms.get(a.matchId);
    const key = `${a.staffId}|${a.matchId}`;
    if (!m || seen.has(key)) continue;
    seen.add(key);
    const row = map.get(a.staffId) ?? { staffId: a.staffId, name: st.get(a.staffId)?.displayName ?? '(Không rõ)', count: 0, hours: 0, shifts: [] };
    const h = matchHours(m);
    row.count++;
    row.hours = round1(row.hours + h);
    row.shifts.push({ staffId: a.staffId, matchId: m.id, startAt: m.startAt, title: m.title, hours: round1(h) });
    map.set(a.staffId, row);
  }
  for (const row of map.values()) row.shifts.sort((a, b) => t(a.startAt) - t(b.startAt));
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// ---------- Misc ----------
/** Start of the week containing the match closest in time to `now` (or null). `weekOf` maps an ISO to its week start. */
export function nearestMatchWeek(matches: Match[], now: Date, weekOf: (iso: string) => string): string | null {
  let best: Match | null = null;
  let bestDiff = Infinity;
  for (const m of matches) {
    if (m.status === 'cancelled') continue;
    const d = Math.abs(t(m.startAt) - now.getTime());
    // prefer upcoming matches on ties
    if (d < bestDiff || (d === bestDiff && t(m.startAt) >= now.getTime())) {
      best = m;
      bestDiff = d;
    }
  }
  return best ? weekOf(best.startAt) : null;
}
