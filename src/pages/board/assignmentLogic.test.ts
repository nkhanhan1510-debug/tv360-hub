import { describe, expect, it } from 'vitest';
import type { Assignment, AssignmentRole, BusySlot, Match, SchedulePublication, Staff } from '@/types';
import { fromLocalInput } from '@/lib/time';
import {
  buildICS,
  busyDeadline,
  computeWeekDiff,
  copyWeekSlots,
  daySegment,
  isAfterDeadline,
  matchesInWeek,
  missingStaff,
  parseRecurrence,
  pickRoleId,
  presenceAt,
  recurrenceRuleFor,
  roleIds,
  sortCandidates,
  weeklyOccurrences,
} from './assignmentLogic';

const T = '2026-01-01T00:00:00.000Z';
const role = (id: string, name: string, sortOrder: number): AssignmentRole => ({ id, name, sortOrder, isActive: true, createdAt: T, updatedAt: T });
const roles = [role('r3', 'Duyệt nội dung', 2), role('r1', 'Trực chính', 0), role('r2', 'Hỗ trợ', 1)];
const asg = (id: string, matchId: string, staffId: string, over: Partial<Assignment> = {}): Assignment => ({
  id,
  matchId,
  staffId,
  roleId: 'r1',
  status: 'published',
  hasConflict: false,
  createdAt: T,
  updatedAt: T,
  ...over,
});
const match = (id: string, date: string, time: string, over: Partial<Match> = {}): Match => ({
  id,
  competitionId: 'c1',
  title: id,
  startAt: fromLocalInput(date, time),
  durationMin: 120,
  bufferBeforeMin: 0,
  bufferAfterMin: 0,
  channelIds: [],
  platformIds: [],
  requiredStaff: 1,
  priority: 'normal',
  status: 'confirmed',
  source: 'manual',
  createdAt: T,
  updatedAt: T,
  ...over,
});
const staff = (id: string, over: Partial<Staff> = {}): Staff => ({
  id,
  fullName: id,
  displayName: id,
  color: '#000',
  systemRole: 'producer',
  maxMatchesPerWeek: 8,
  status: 'active',
  preferredCompetitionIds: [],
  createdAt: T,
  updatedAt: T,
  ...over,
});
const busy = (id: string, staffId: string, s: string, e: string): BusySlot => ({ id, staffId, startAt: s, endAt: e, kind: 'personal', createdAt: T, updatedAt: T });

describe('roles', () => {
  it('finds main/support by name', () => {
    expect(roleIds(roles)).toMatchObject({ main: 'r1', support: 'r2' });
  });
  it('main when no assignment, support otherwise', () => {
    expect(pickRoleId('m1', roles, [])).toBe('r1');
    expect(pickRoleId('m1', roles, [asg('a1', 'm1', 's1')])).toBe('r2');
    expect(pickRoleId('m1', roles, [asg('a1', 'm1', 's1', { status: 'cancelled' })])).toBe('r1');
    expect(pickRoleId('m1', roles, [asg('a1', 'm1', 's1')], 'a1')).toBe('r1');
  });
});

describe('busy deadline', () => {
  const settings = { busyDeadlineWeekday: 0, busyDeadlineHour: 20 };
  it('is Sunday 20:00 of the previous week', () => {
    // week of Mon 2026-10-26 → deadline Sun 2026-10-25 20:00 VN
    expect(busyDeadline('2026-10-26', settings).toISOString()).toBe(fromLocalInput('2026-10-25', '20:00'));
  });
  it('supports other weekdays (Friday 18h)', () => {
    expect(busyDeadline('2026-10-26', { busyDeadlineWeekday: 5, busyDeadlineHour: 18 }).toISOString()).toBe(fromLocalInput('2026-10-23', '18:00'));
  });
  it('late after deadline', () => {
    expect(isAfterDeadline('2026-10-26', settings, new Date(fromLocalInput('2026-10-25', '19:59')))).toBe(false);
    expect(isAfterDeadline('2026-10-26', settings, new Date(fromLocalInput('2026-10-25', '20:01')))).toBe(true);
  });
});

describe('recurrence & copy', () => {
  it('creates N weekly occurrences incl. overnight', () => {
    const occ = weeklyOccurrences(fromLocalInput('2026-10-27', '22:00'), fromLocalInput('2026-10-28', '02:00'), 3);
    expect(occ).toHaveLength(3);
    expect(occ[2].startAt).toBe(fromLocalInput('2026-11-10', '22:00'));
    expect(occ[2].endAt).toBe(fromLocalInput('2026-11-11', '02:00'));
  });
  it('rule round-trip', () => {
    expect(parseRecurrence(recurrenceRuleFor(4, 'abc'))).toEqual({ count: 4, uid: 'abc' });
    expect(parseRecurrence(null)).toBeNull();
  });
  it('copies last week slots, skipping duplicates', () => {
    const src = [
      busy('b1', 's1', fromLocalInput('2026-10-20', '18:00'), fromLocalInput('2026-10-20', '21:00')),
      busy('b2', 's1', fromLocalInput('2026-10-28', '18:00'), fromLocalInput('2026-10-28', '21:00')), // other week
      busy('b3', 's1', fromLocalInput('2026-10-21', '18:00'), fromLocalInput('2026-10-21', '21:00')),
    ];
    const existing = [busy('x', 's1', fromLocalInput('2026-10-28', '18:00'), fromLocalInput('2026-10-28', '21:00'))];
    const out = copyWeekSlots(src, existing, '2026-10-19');
    expect(out).toHaveLength(1);
    expect(out[0].startAt).toBe(fromLocalInput('2026-10-27', '18:00'));
  });
});

describe('daySegment', () => {
  it('splits overnight slot across days', () => {
    const s = fromLocalInput('2026-10-27', '22:00');
    const e = fromLocalInput('2026-10-28', '02:00');
    expect(daySegment(s, e, '2026-10-27')).toEqual({ startMin: 22 * 60, endMin: 24 * 60 });
    expect(daySegment(s, e, '2026-10-28')).toEqual({ startMin: 0, endMin: 120 });
    expect(daySegment(s, e, '2026-10-29')).toBeNull();
  });
});

describe('presence', () => {
  it('online / offline / on duty', () => {
    const m = match('m1', '2026-10-30', '17:00');
    const res = presenceAt(new Date(fromLocalInput('2026-10-30', '18:00')), {
      matches: [m],
      assignments: [asg('a1', 'm1', 's1')],
      busySlots: [busy('b', 's2', fromLocalInput('2026-10-30', '17:30'), fromLocalInput('2026-10-30', '19:00'))],
      staff: [staff('s1'), staff('s2'), staff('s3'), staff('v', { systemRole: 'viewer' })],
    });
    expect(res.map((r) => [r.staff.id, r.state])).toEqual([
      ['s1', 'on_duty'],
      ['s2', 'offline'],
      ['s3', 'online'],
    ]);
  });
  it('end of interval is exclusive', () => {
    const m = match('m1', '2026-10-30', '17:00');
    const [r] = presenceAt(new Date(fromLocalInput('2026-10-30', '19:00')), { matches: [m], assignments: [asg('a1', 'm1', 's1')], busySlots: [], staff: [staff('s1')] });
    expect(r.state).toBe('online');
  });
});

describe('week helpers', () => {
  const m1 = match('m1', '2026-10-26', '20:00', { requiredStaff: 2 });
  const m2 = match('m2', '2026-11-01', '23:59');
  const m3 = match('m3', '2026-11-02', '06:00');
  it('matchesInWeek uses VN local week', () => {
    expect(matchesInWeek([m3, m2, m1], '2026-10-26').map((m) => m.id)).toEqual(['m1', 'm2']);
  });
  it('matchesInWeek: Monday-night match (rạng sáng T2) belongs to the previous week', () => {
    const night = match('mn', '2026-11-02', '01:30');
    expect(matchesInWeek([m3, night, m1], '2026-10-26').map((m) => m.id)).toEqual(['m1', 'mn']);
    expect(matchesInWeek([m3, night, m1], '2026-11-02').map((m) => m.id)).toEqual(['m3']);
  });
  it('missingStaff', () => {
    expect(missingStaff(m1, [asg('a', 'm1', 's1')])).toBe(1);
    expect(missingStaff(m2, [asg('a', 'm2', 's1')])).toBe(0);
  });
  it('diff: drafts are added, cancelled after last publish are removed', () => {
    const pub: SchedulePublication = { id: 'p', weekStart: '2026-10-26', publishedBy: 'x', publishedAt: '2026-10-20T00:00:00.000Z', createdAt: T, updatedAt: T };
    const d = computeWeekDiff('2026-10-26', [m1, m2, m3], [
      asg('a1', 'm1', 's1', { status: 'draft' }),
      asg('a2', 'm2', 's1', { status: 'cancelled', updatedAt: '2026-10-21T00:00:00.000Z' }),
      asg('a3', 'm2', 's2', { status: 'cancelled', updatedAt: '2026-10-19T00:00:00.000Z' }),
      asg('a4', 'm3', 's2', { status: 'draft' }),
    ], [pub]);
    expect(d.added.map((a) => a.id)).toEqual(['a1']);
    expect(d.removed.map((a) => a.id)).toEqual(['a2']);
  });
});

describe('sortCandidates', () => {
  it('green → amber → red, then hours', () => {
    const c = (id: string, level: 'ok' | 'warn' | 'error' | 'blocked', hours: number) => ({ staff: staff(id), result: { level, issues: [] }, matches: 0, hours });
    expect(sortCandidates([c('a', 'error', 0), c('b', 'warn', 1), c('c', 'ok', 5), c('d', 'ok', 2), c('e', 'blocked', 0)]).map((x) => x.staff.id)).toEqual(['d', 'c', 'b', 'a', 'e']);
  });
});

describe('ICS', () => {
  it('builds a valid calendar', () => {
    const ics = buildICS([{ uid: 'a1', start: '2026-10-30T10:00:00.000Z', end: '2026-10-30T12:00:00.000Z', summary: 'A vs B, Trực chính' }], 'X', new Date('2026-10-01T00:00:00Z'));
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20261030T100000Z');
    expect(ics).toContain('SUMMARY:A vs B\\, Trực chính');
    expect(ics.trim().endsWith('END:VCALENDAR')).toBe(true);
  });
});

describe('board checkFor parallel level (consistency)', () => {
  it('passes parallelLevelFor: newsletter overlap is warn', async () => {
    const { checkFor } = await import('./assignmentLogic');
    const { parallelLevelFor } = await import('@/lib/conflicts');
    expect(typeof checkFor).toBe('function');
    expect(parallelLevelFor({ newsletters: 2 })).toBe('warn');
  });
});
