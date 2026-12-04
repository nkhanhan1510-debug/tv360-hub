import { describe, expect, it } from 'vitest';
import type { Assignment, Competition, Match, PublishingRecord, ShiftSwapRequest, Sport, Staff, Task } from '@/types';
import { fromLocalInput, weekRange, weekStart } from '@/lib/time';
import {
  balance,
  coverageStats,
  eventCounts,
  matchesByChannel,
  matchesByCompetition,
  matchesBySport,
  nearestMatchWeek,
  nightShifts,
  publishingByPlatform,
  staffStats,
  taskStats,
  teamTotals,
} from './aggregations';
import { newsletterShifts } from '@/lib/shifts';
import type { Newsletter, NewsletterTask } from '@/types';

const ts = '2026-01-01T00:00:00.000Z';
const base = (id: string) => ({ id, createdAt: ts, updatedAt: ts });

const staff = (id: string, name: string): Staff => ({
  ...base(id),
  fullName: name,
  displayName: name,
  color: '#000',
  systemRole: 'producer',
  maxMatchesPerWeek: 8,
  status: 'active',
  preferredCompetitionIds: [],
});

const match = (id: string, date: string, time: string, extra: Partial<Match> = {}): Match => ({
  ...base(id),
  competitionId: 'c1',
  title: `M ${id}`,
  startAt: fromLocalInput(date, time),
  durationMin: 120,
  bufferBeforeMin: 0,
  bufferAfterMin: 0,
  channelIds: ['ch1'],
  platformIds: [],
  requiredStaff: 1,
  priority: 'normal',
  status: 'confirmed',
  source: 'manual',
  ...extra,
});

const asg = (id: string, matchId: string, staffId: string, extra: Partial<Assignment> = {}): Assignment => ({
  ...base(id),
  matchId,
  staffId,
  roleId: 'r1',
  status: 'published',
  hasConflict: false,
  ...extra,
});

const WEEK = weekRange('2026-09-21');
const S = [staff('s1', 'A'), staff('s2', 'B'), staff('s3', 'C')];
const M = [
  match('m1', '2026-09-22', '01:45'), // night
  match('m2', '2026-09-22', '20:00', { requiredStaff: 2, channelIds: ['ch1', 'ch2'] }),
  match('m3', '2026-09-23', '23:00', { competitionId: 'c2', channelIds: [] }),
  match('m4', '2026-09-24', '02:00', { status: 'cancelled' }),
  match('m5', '2026-09-30', '02:00'), // next week
];
const A = [
  asg('a1', 'm1', 's1'),
  asg('a2', 'm2', 's1', { hasConflict: true, overrideReason: 'ok' }),
  asg('a3', 'm4', 's2'),
  asg('a4', 'm5', 's2'),
  asg('a5', 'm3', 's2', { status: 'cancelled' }),
  asg('a6', 'm1', 's1'), // duplicate
];

describe('coverageStats', () => {
  it('counts unassigned / understaffed / conflict / overridden for active matches', () => {
    const r = coverageStats(M.slice(0, 4), A);
    expect(r).toEqual({ total: 3, unassigned: 1, understaffed: 1, conflict: 1, overridden: 1 });
  });
});

describe('staffStats', () => {
  it('dedupes, skips inactive and outside range', () => {
    const rows = staffStats(S, M, A, WEEK);
    const s1 = rows.find((r) => r.staffId === 's1')!;
    expect(s1.matches).toBe(2);
    expect(s1.hours).toBe(4);
    expect(s1.nightMatches).toBe(1);
    expect(rows.find((r) => r.staffId === 's2')!.matches).toBe(0);
    expect(rows).toHaveLength(3);
  });
});

describe('balance', () => {
  it('computes mean/std/min/max', () => {
    const b = balance([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(b.mean).toBe(5);
    expect(b.std).toBe(2);
    expect(b.min).toBe(2);
    expect(b.max).toBe(9);
    expect(b.spread).toBe(7);
    expect(b.cv).toBe(40);
  });
  it('handles empty', () => expect(balance([]).std).toBe(0));
});

describe('matchesBy*', () => {
  const comps = [
    { ...base('c1'), name: 'UEFA Nations League', shortName: 'UNL', sportId: 'sp1', primaryColor: '#f00' },
    { ...base('c2'), name: 'V-League', shortName: 'VL', sportId: 'sp1', primaryColor: '#00f' },
  ] as Competition[];
  it('by competition', () => {
    const r = matchesByCompetition(M, comps, WEEK);
    expect(r.map((x) => [x.name, x.count])).toEqual([
      ['UNL', 2],
      ['VL', 1],
    ]);
  });
  it('by sport', () => {
    const r = matchesBySport(M, comps, [{ ...base('sp1'), name: 'Bóng đá' } as Sport], WEEK);
    expect(r).toEqual([expect.objectContaining({ name: 'Bóng đá', count: 3, hours: 6 })]);
  });
  it('by channel counts multi-channel and no-channel', () => {
    const r = matchesByChannel(M, [{ ...base('ch1'), name: 'K1', sortOrder: 0, isActive: true }], WEEK);
    expect(Object.fromEntries(r.map((x) => [x.name, x.count]))).toEqual({ K1: 2, '(Không rõ)': 1, '(Chưa có kênh)': 1 });
  });
});

describe('taskStats', () => {
  const task = (id: string, extra: Partial<Task>): Task => ({ ...base(id), title: id, priority: 'normal', status: 'todo', checklist: [], ...extra });
  const tasks = [
    task('t1', { assigneeId: 's1', status: 'done', deadlineAt: '2026-09-22T10:00:00Z', updatedAt: '2026-09-22T09:00:00Z' }),
    task('t2', { assigneeId: 's1', status: 'done', deadlineAt: '2026-09-22T10:00:00Z', updatedAt: '2026-09-22T11:00:00Z' }),
    task('t3', { assigneeId: 's1', status: 'in_progress', deadlineAt: '2026-09-23T10:00:00Z' }),
    task('t4', { assigneeId: null, status: 'todo', deadlineAt: '2026-09-27T10:00:00Z' }),
    task('t5', { assigneeId: 's1', status: 'todo', deadlineAt: '2026-10-10T10:00:00Z' }),
  ];
  it('groups by assignee with on-time rate and overdue', () => {
    const now = new Date('2026-09-25T00:00:00Z');
    const r = taskStats(tasks, WEEK, now, 'assignee', new Map([['s1', 'A']]));
    const a = r.find((x) => x.id === 's1')!;
    expect(a).toMatchObject({ total: 3, done: 2, open: 1, overdue: 1, onTime: 1, late: 1, onTimeRate: 50 });
    const un = r.find((x) => x.id === '_')!;
    expect(un).toMatchObject({ name: '(Chưa giao)', total: 1, overdue: 0, onTimeRate: null });
  });
});

describe('publishingByPlatform', () => {
  const rec = (id: string, extra: Partial<PublishingRecord>): PublishingRecord => ({ ...base(id), title: id, status: 'published', ...extra });
  it('counts published/scheduled/error in range', () => {
    const r = publishingByPlatform(
      [
        rec('p1', { platformId: 'fb', publishedAt: '2026-09-22T00:00:00Z' }),
        rec('p2', { platformId: 'fb', status: 'scheduled', scheduledAt: '2026-09-23T00:00:00Z' }),
        rec('p3', { platformId: 'yt', status: 'error', scheduledAt: '2026-09-23T00:00:00Z' }),
        rec('p4', { platformId: 'fb', publishedAt: '2026-10-22T00:00:00Z' }),
      ],
      [{ ...base('fb'), name: 'Facebook', sortOrder: 0, isActive: true }],
      WEEK,
    );
    expect(r[0]).toMatchObject({ name: 'Facebook', published: 1, scheduled: 1, error: 0 });
    expect(r[1]).toMatchObject({ id: 'yt', error: 1 });
  });
});

describe('eventCounts', () => {
  it('counts conflicts, overrides and swaps', () => {
    const sw = (id: string, status: ShiftSwapRequest['status'], createdAt = '2026-09-22T00:00:00Z'): ShiftSwapRequest => ({
      ...base(id),
      createdAt,
      assignmentId: 'a1',
      fromStaffId: 's1',
      toStaffId: 's2',
      status,
    });
    const r = eventCounts(M, A, [sw('w1', 'approved'), sw('w2', 'pending'), sw('w3', 'rejected'), sw('w4', 'approved', '2026-12-01T00:00:00Z')], WEEK);
    expect(r).toEqual({ conflicts: 1, overrides: 1, swapsTotal: 3, swapsApproved: 1, swapsRejected: 1, swapsPending: 1 });
  });
});

describe('nightShifts', () => {
  it('lists night matches per staff in range', () => {
    const r = nightShifts(S, M, A, WEEK);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ staffId: 's1', count: 1, hours: 2 });
    expect(r[0].shifts[0].matchId).toBe('m1');
  });
});

describe('nearestMatchWeek', () => {
  it('returns week of closest match', () => {
    expect(nearestMatchWeek(M, new Date('2026-11-08T00:00:00Z'), weekStart)).toBe('2026-09-28');
    expect(nearestMatchWeek([], new Date(), weekStart)).toBeNull();
  });
});

describe('newsletter workload in reports', () => {
  const nl = (id: string, date: string, time: string): Newsletter => ({ ...base(id), date, slotIndex: 0, time, status: 'draft' });
  const nt = (id: string, newsletterId: string, kind: NewsletterTask['kind'], staffId: string): NewsletterTask => ({ ...base(id), newsletterId, kind, staffId });
  const W = weekRange(weekStart(fromLocalInput('2026-10-28', '12:00')));
  const newsletters = [nl('n1', '2026-10-28', '00:30'), nl('n2', '2026-10-29', '07:00')];
  const tasks = [nt('t1', 'n1', 'script', 's1'), nt('t2', 'n1', 'voice', 's1'), nt('t3', 'n2', 'edit_h', 's2')];

  it('00:30 newsletter starts 23:30 previous day', () => {
    const [sh] = newsletterShifts(newsletters, tasks).filter((x) => x.refId === 'n1');
    expect(new Date(sh.start).getTime()).toBe(new Date(fromLocalInput('2026-10-27', '23:30')).getTime());
  });

  it('staffStats adds newsletter columns and team averages use totals', () => {
    const rows = staffStats([staff('s1', 'A'), staff('s2', 'B')], [], [], W, { newsletters, newsletterTasks: tasks });
    expect(rows[0]).toMatchObject({ matches: 0, newsletterShifts: 1, newsletterHours: 1, totalShifts: 1, totalHours: 1 });
    expect(teamTotals(rows)).toMatchObject({ totalShifts: 2, totalHours: 2, avgShifts: 1, avgHours: 1 });
  });
});
