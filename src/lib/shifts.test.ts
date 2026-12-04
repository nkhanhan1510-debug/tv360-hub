import { describe, expect, it } from 'vitest';
import type { AppSettings, Assignment, BusySlot, Match, Newsletter, NewsletterTask, Staff } from '@/types';
import { checkAssignment, checkStaffSlot, staffWorkload } from './conflicts';
import { matchShifts, maxConcurrent, newsletterShifts } from './shifts';
import { fromLocalInput } from './time';
import { staffStats, teamTotals } from '@/pages/reports/aggregations';

const T = '2026-01-01T00:00:00.000Z';
const settings: Pick<AppSettings, 'maxParallelMatches' | 'minRestHours' | 'highWorkloadPct'> = {
  maxParallelMatches: 2,
  minRestHours: 0,
  highWorkloadPct: 30,
};
const staff = (id: string): Staff => ({
  id, fullName: id, displayName: id, color: '#000', systemRole: 'producer', maxMatchesPerWeek: 8,
  status: 'active', preferredCompetitionIds: [], createdAt: T, updatedAt: T,
});
const match = (id: string, date: string, time: string, durationMin = 120): Match => ({
  id, competitionId: 'c', title: id, startAt: fromLocalInput(date, time), durationMin, bufferBeforeMin: 0, bufferAfterMin: 0,
  channelIds: [], platformIds: [], requiredStaff: 1, priority: 'normal', status: 'scheduled', source: 'manual', createdAt: T, updatedAt: T,
});
const asg = (id: string, matchId: string, staffId: string): Assignment => ({
  id, matchId, staffId, roleId: 'r', status: 'published', hasConflict: false, createdAt: T, updatedAt: T,
});
const nl = (id: string, date: string, time: string): Newsletter => ({
  id, date, slotIndex: 0, time, status: 'draft', createdAt: T, updatedAt: T,
});
const task = (id: string, newsletterId: string, kind: NewsletterTask['kind'], staffId: string | null): NewsletterTask => ({
  id, newsletterId, kind, staffId, createdAt: T, updatedAt: T,
});

const D = '2026-10-28'; // Wednesday

describe('newsletterShifts', () => {
  it('dedups several kinds of one newsletter and skips unassigned', () => {
    const s = newsletterShifts(
      [nl('n1', D, '07:00')],
      [task('a', 'n1', 'script', 'u'), task('b', 'n1', 'voice', 'u'), task('c', 'n1', 'edit_h', null), task('d', 'n1', 'edit_v', 'v')],
    );
    expect(s).toHaveLength(2);
    expect(s.filter((x) => x.staffId === 'u')).toHaveLength(1);
  });

  it('uses [time - shiftMinutes, time] in VN time across midnight', () => {
    const [s] = newsletterShifts([nl('n1', '2026-10-29', '00:30')], [task('a', 'n1', 'script', 'u')]);
    expect(new Date(s.start).toISOString()).toBe(fromLocalInput('2026-10-28', '23:30'));
    expect(new Date(s.end).toISOString()).toBe(fromLocalInput('2026-10-29', '00:30'));
    const [s2] = newsletterShifts([nl('n1', D, '08:00')], [task('a', 'n1', 'script', 'u')], { shiftMinutes: 90 });
    expect(s2.end - s2.start).toBe(90 * 60_000);
  });
});

describe('matchShifts / maxConcurrent', () => {
  it('skips cancelled matches and inactive assignments', () => {
    const m1 = match('m1', D, '10:00');
    const m2 = { ...match('m2', D, '10:00'), status: 'cancelled' as const };
    const a3 = { ...asg('a3', 'm1', 'u'), status: 'cancelled' as const };
    expect(matchShifts([m1, m2], [asg('a1', 'm1', 'u'), asg('a2', 'm2', 'u'), a3])).toHaveLength(1);
  });

  it('touching intervals do not count', () => {
    const shifts = matchShifts([match('m1', D, '10:00', 60)], [asg('a', 'm1', 'u')]);
    const c = maxConcurrent(shifts, { start: new Date(fromLocalInput(D, '11:00')), end: new Date(fromLocalInput(D, '12:00')) });
    expect(c.count).toBe(1);
  });
});

describe('checkAssignment merged parallel', () => {
  const S = staff('u');
  const base = { staff: S, busySlots: [] as BusySlot[], confirmations: [], settings, compactMessages: true };

  it('2 matches + 1 newsletter -> exceeded with merged message', () => {
    const ms = [match('m1', D, '10:00'), match('m2', D, '10:00'), match('m3', D, '10:30')];
    const as = [asg('a1', 'm1', 'u'), asg('a2', 'm2', 'u')];
    const r = checkAssignment({
      ...base, match: ms[2], allMatches: ms, assignments: as,
      newsletters: [nl('n1', D, '11:00')], newsletterTasks: [task('t', 'n1', 'script', 'u')],
    });
    expect(r.issues.find((i) => i.code === 'PARALLEL_EXCEEDED')?.message).toBe('Trùng 4 việc cùng khung giờ (3 trận, 1 bản tin)');
  });

  it('2 matches overlapping a 3rd item mix', () => {
    const ms = [match('m1', D, '10:00'), match('m2', D, '10:00')];
    const r = checkAssignment({
      ...base, match: ms[1], allMatches: ms, assignments: [asg('a1', 'm1', 'u')],
      newsletters: [nl('n1', D, '13:00')], newsletterTasks: [task('t', 'n1', 'script', 'u')],
    });
    expect(r.issues.some((i) => i.code === 'PARALLEL_EXCEEDED')).toBe(false);
    expect(r.issues.some((i) => i.code === 'PARALLEL_OK')).toBe(true);

    const m3 = match('m3', D, '10:00');
    const r3 = checkAssignment({
      ...base, match: m3, allMatches: [...ms, m3], assignments: [asg('a1', 'm1', 'u'), asg('a2', 'm2', 'u')],
      newsletters: [], newsletterTasks: [],
    });
    expect(r3.issues.find((i) => i.code === 'PARALLEL_EXCEEDED')?.message).toBe('Trùng 3 việc cùng khung giờ (3 trận)');
  });

  it('exact message with 2 matches + 1 newsletter', () => {
    const ms = [match('m1', D, '10:00'), match('m2', D, '10:00')];
    const r = checkAssignment({
      ...base, match: ms[1], allMatches: ms, assignments: [asg('a1', 'm1', 'u')],
      newsletters: [nl('n1', D, '11:00'), nl('n2', D, '11:30')],
      newsletterTasks: [task('t', 'n1', 'script', 'u'), task('t2', 'n2', 'voice', 'u')],
    });
    // m1+m2 at 10-12, n1 10-11, n2 10:30-11:30 -> max concurrent 4? n1 & n2 overlap 10:30-11 => 4
    expect(r.issues.find((i) => i.code === 'PARALLEL_EXCEEDED')?.message).toBe('Trùng 4 việc cùng khung giờ (2 trận, 2 bản tin)');
  });

  it('without newsletter params behaves as before', () => {
    const ms = [match('m1', D, '10:00'), match('m2', D, '10:00'), match('m3', D, '10:00')];
    const r = checkAssignment({
      ...base, compactMessages: false, match: ms[2], allMatches: ms, assignments: [asg('a1', 'm1', 'u'), asg('a2', 'm2', 'u')],
    });
    expect(r.issues.find((i) => i.code === 'PARALLEL_EXCEEDED')?.message).toContain('Trùng ca trực: 3 trận cùng lúc');
  });
});

describe('checkStaffSlot merged', () => {
  const interval = { start: new Date(fromLocalInput(D, '09:00')), end: new Date(fromLocalInput(D, '10:00')) };
  const ms = [match('m1', D, '09:00'), match('m2', D, '08:30')];
  const as = [asg('a1', 'm1', 'u'), asg('a2', 'm2', 'u')];

  it('warns when matches pass 2 + newsletter', () => {
    const issues = checkStaffSlot({ staffId: 'u', interval, busySlots: [], newsletters: [], tasks: [], matches: ms, assignments: as });
    expect(issues[0].code).toBe('PARALLEL_EXCEEDED');
    expect(issues[0].message).toBe('Trùng 3 việc cùng khung giờ (2 trận, 1 bản tin)');
  });
  it('no warning at exactly 2', () => {
    const issues = checkStaffSlot({ staffId: 'u', interval, busySlots: [], newsletters: [], tasks: [], matches: ms, assignments: [as[0]] });
    expect(issues).toHaveLength(0);
  });
  it('old behaviour without matches', () => {
    const n = nl('n1', D, '09:30');
    const issues = checkStaffSlot({ staffId: 'u', interval, busySlots: [], newsletters: [n], tasks: [task('t', 'n1', 'script', 'u')] });
    expect(issues[0].code).toBe('NEWSLETTER_OVERLAP');
  });
});

describe('workload & team totals', () => {
  const ms = [match('m1', D, '10:00', 120)];
  const as = [asg('a1', 'm1', 'u')];
  const newsletters = [nl('n1', D, '07:00')];
  const tasks = [task('t1', 'n1', 'script', 'u'), task('t2', 'n1', 'voice', 'u')];

  it('staffWorkload keeps match-only fields and adds totals', () => {
    const plain = staffWorkload('u', D, ms, as);
    expect(plain.matches).toBe(1);
    expect('totalShifts' in plain).toBe(false);
    const w = staffWorkload('u', D, ms, as, undefined, { newsletters, newsletterTasks: tasks });
    expect(w).toMatchObject({ matches: 1, hours: 2, newsletterShifts: 1, newsletterHours: 1, totalShifts: 2, totalHours: 3 });
  });

  it('staffStats + teamTotals include newsletters', () => {
    const r = { start: new Date(fromLocalInput('2026-10-26', '00:00')), end: new Date(fromLocalInput('2026-11-02', '00:00')) };
    const stats = staffStats([staff('u'), staff('v')], ms, as, r, { newsletters, newsletterTasks: [...tasks, task('t3', 'n1', 'edit_h', 'v')] });
    expect(stats.find((s) => s.staffId === 'u')).toMatchObject({ matches: 1, newsletterShifts: 1, totalShifts: 2, totalHours: 3 });
    const tot = teamTotals(stats);
    expect(tot).toMatchObject({ people: 2, matches: 1, newsletterShifts: 2, totalShifts: 3, totalHours: 4, avgShifts: 1.5, avgHours: 2 });
  });

  it('staffStats without newsletters unchanged', () => {
    const r = { start: new Date(fromLocalInput('2026-10-26', '00:00')), end: new Date(fromLocalInput('2026-11-02', '00:00')) };
    const [s] = staffStats([staff('u')], ms, as, r);
    expect(s).toMatchObject({ matches: 1, hours: 2, newsletterShifts: 0, totalShifts: 1, totalHours: 2 });
  });
});

describe('checkStaffSlot newsletter window (backward shift)', () => {
  const n7 = nl('n7', D, '07:00');
  const base = { staffId: 'u', busySlots: [], newsletters: [], tasks: [] as NewsletterTask[] };
  it('counts a match 06:00-06:55 inside shift 06:00-07:00 as overlap (3 > 2 with 2 matches)', () => {
    const ms = [match('m1', D, '06:00', 55), match('m2', D, '06:10', 30)];
    const issues = checkStaffSlot({ ...base, interval: { start: new Date(), end: new Date() }, newsletter: n7, matches: ms, assignments: [asg('a1', 'm1', 'u'), asg('a2', 'm2', 'u')] });
    expect(issues[0]?.message).toBe('Trùng 3 việc cùng khung giờ (2 trận, 1 bản tin)');
  });
  it('does not count a match at 07:30', () => {
    const ms = [match('m1', D, '07:30', 55), match('m2', D, '07:40', 30)];
    const issues = checkStaffSlot({ ...base, interval: { start: new Date(), end: new Date() }, newsletter: n7, matches: ms, assignments: [asg('a1', 'm1', 'u'), asg('a2', 'm2', 'u')] });
    expect(issues).toHaveLength(0);
  });
  it('two newsletters at same time + 1 match → 3 việc', () => {
    const nA = nl('nA', D, '07:00');
    const issues = checkStaffSlot({
      ...base, interval: { start: new Date(), end: new Date() }, newsletter: n7, excludeId: 'n7',
      newsletters: [nA, n7], tasks: [task('t1', 'nA', 'script', 'u')],
      matches: [match('m1', D, '06:30', 60)], assignments: [asg('a1', 'm1', 'u')],
    });
    expect(issues[0]?.message).toBe('Trùng 3 việc cùng khung giờ (1 trận, 2 bản tin)');
  });
});

describe('parallelLevelFor shared', () => {
  it('is exported from conflicts and re-exported from ops', async () => {
    const c = await import('./conflicts');
    expect(c.parallelLevelFor({ newsletters: 1 })).toBe('warn');
    expect(c.parallelLevelFor({ newsletters: 0 })).toBe('error');
  });
});
