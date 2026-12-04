import { describe, expect, it } from 'vitest';
import type { AppSettings, Assignment, AvailabilityConfirmation, BusySlot, Match, Staff } from '@/types';
import { checkAssignment, conflictFields, evaluateOverride, staffWorkload, suggestAssignments } from './conflicts';
import { fromLocalInput, weekStart } from './time';

const T = '2026-01-01T00:00:00.000Z';
const settings: Pick<AppSettings, 'maxParallelMatches' | 'minRestHours' | 'highWorkloadPct'> = {
  maxParallelMatches: 2,
  minRestHours: 0,
  highWorkloadPct: 30,
};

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

const match = (id: string, date: string, time: string, durationMin = 120): Match => ({
  id,
  competitionId: 'c1',
  title: id,
  startAt: fromLocalInput(date, time),
  durationMin,
  bufferBeforeMin: 0,
  bufferAfterMin: 0,
  channelIds: [],
  platformIds: [],
  requiredStaff: 1,
  priority: 'normal',
  status: 'scheduled',
  source: 'manual',
  createdAt: T,
  updatedAt: T,
});

const asg = (id: string, matchId: string, staffId: string): Assignment => ({
  id,
  matchId,
  staffId,
  roleId: 'r1',
  status: 'published',
  hasConflict: false,
  createdAt: T,
  updatedAt: T,
});

const busy = (staffId: string, date: string, from: string, to: string): BusySlot => ({
  id: 'b-' + from,
  staffId,
  startAt: fromLocalInput(date, from),
  endAt: fromLocalInput(date, to),
  kind: 'personal',
  createdAt: T,
  updatedAt: T,
});

const D = '2026-10-30';
const S = staff('Tú');
const confirmed: AvailabilityConfirmation[] = [
  { id: 'cf', staffId: 'Tú', weekStart: weekStart(fromLocalInput(D, '12:00')), confirmedAt: T, isLate: false, createdAt: T, updatedAt: T },
];

const run = (m: Match, opts: Partial<Parameters<typeof checkAssignment>[0]> = {}) =>
  checkAssignment({
    match: m,
    staff: S,
    allMatches: [m],
    assignments: [],
    busySlots: [],
    confirmations: confirmed,
    settings,
    ...opts,
  });

const codes = (r: ReturnType<typeof checkAssignment>) => r.issues.map((i) => i.code);

describe('checkAssignment (spec 8.1)', () => {
  it('free staff -> ok', () => {
    expect(run(match('m', D, '20:00')).level).toBe('ok');
  });

  it('1. busy 18–22, match 20–22 -> error', () => {
    const r = run(match('m', D, '20:00'), { busySlots: [busy('Tú', D, '18:00', '22:00')] });
    expect(r.level).toBe('error');
    expect(codes(r)).toContain('BUSY_OVERLAP');
  });

  it('2. busy 18–22, match 17–19 (partial) -> error', () => {
    const r = run(match('m', D, '17:00'), { busySlots: [busy('Tú', D, '18:00', '22:00')] });
    expect(r.level).toBe('error');
  });

  it('busy of another staff member is ignored', () => {
    expect(run(match('m', D, '20:00'), { busySlots: [busy('An', D, '18:00', '22:00')] }).level).toBe('ok');
  });

  it('3. shift 20–22 + new 21–23 with parallel limit 1 -> error', () => {
    const a = match('a', D, '20:00');
    const b = match('b', D, '21:00');
    const r = run(b, { allMatches: [a, b], assignments: [asg('x', 'a', 'Tú')], settings: { ...settings, maxParallelMatches: 1 } });
    expect(r.level).toBe('error');
    expect(codes(r)).toContain('PARALLEL_EXCEEDED');
  });

  it('4. shift ends 22:00, new starts 22:00 -> no conflict', () => {
    const a = match('a', D, '20:00');
    const b = match('b', D, '22:00');
    const r = run(b, { allMatches: [a, b], assignments: [asg('x', 'a', 'Tú')], settings: { ...settings, maxParallelMatches: 1 } });
    expect(r.level).toBe('ok');
  });

  it('5. two matches at 01:45 with limit 2 -> warn; third -> error', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => match(id, D, '01:45'));
    const all = [a, b, c];
    const r2 = run(b, { allMatches: all, assignments: [asg('x', 'a', 'Tú')] });
    expect(r2.level).toBe('warn');
    expect(codes(r2)).toContain('PARALLEL_OK');
    const r3 = run(c, { allMatches: all, assignments: [asg('x', 'a', 'Tú'), asg('y', 'b', 'Tú')] });
    expect(r3.level).toBe('error');
    expect(codes(r3)).toContain('PARALLEL_EXCEEDED');
  });

  it('6. duration 120 -> 150 re-evaluates conflicts', () => {
    const a = match('a', D, '20:00');
    const b = match('b', D, '22:15');
    const s1 = { ...settings, maxParallelMatches: 1 };
    expect(run(b, { allMatches: [a, b], assignments: [asg('x', 'a', 'Tú')], settings: s1 }).level).toBe('ok');
    const a150 = { ...a, durationMin: 150 };
    expect(run(b, { allMatches: [a150, b], assignments: [asg('x', 'a', 'Tú')], settings: s1 }).level).toBe('error');
  });

  it('7. 23:00 + 120 crosses midnight and conflicts with 00:30 next day', () => {
    const a = match('a', D, '23:00');
    const b = match('b', '2026-10-31', '00:30');
    const r = run(b, { allMatches: [a, b], assignments: [asg('x', 'a', 'Tú')], settings: { ...settings, maxParallelMatches: 1 } });
    expect(r.level).toBe('error');
  });

  it('8. unconfirmed week -> warn', () => {
    const r = run(match('m', D, '20:00'), { confirmations: [] });
    expect(r.level).toBe('warn');
    expect(codes(r)).toContain('UNCONFIRMED_WEEK');
  });

  it('9. override requires a reason; with reason saved & keeps warning label', () => {
    const r = run(match('m', D, '20:00'), { busySlots: [busy('Tú', D, '18:00', '22:00')] });
    expect(evaluateOverride(r, '').allowed).toBe(false);
    expect(evaluateOverride(r, '   ').allowed).toBe(false);
    expect(evaluateOverride(r, 'Thiếu người', false).allowed).toBe(false);
    const ok = evaluateOverride(r, 'Thiếu người');
    expect(ok.allowed).toBe(true);
    expect(ok.requiresOverride).toBe(true);
    const f = conflictFields(r, { reason: 'Thiếu người', by: 'Long' });
    expect(f.hasConflict).toBe(true);
    expect(f.overrideReason).toBe('Thiếu người');
    expect(f.conflictDetails?.[0].code).toBe('BUSY_OVERLAP');
  });

  it('10. same staff twice in the same match -> blocked', () => {
    const m = match('m', D, '20:00');
    const r = run(m, { assignments: [asg('x', 'm', 'Tú')] });
    expect(r.level).toBe('blocked');
    expect(codes(r)).toContain('DUPLICATE_IN_MATCH');
    expect(evaluateOverride(r, 'abc').allowed).toBe(false);
    // excluding the existing assignment (re-check) is fine
    expect(run(m, { assignments: [asg('x', 'm', 'Tú')], excludeAssignmentId: 'x' }).level).toBe('ok');
  });

  it('10b. same staff, different role in same match -> allowed; same role -> blocked', () => {
    const m = match('m', D, '20:00');
    const existing = [asg('x', 'm', 'Tú')]; // role r1
    expect(codes(run(m, { assignments: existing, roleId: 'r2' }))).not.toContain('DUPLICATE_IN_MATCH');
    expect(codes(run(m, { assignments: existing, roleId: 'r1' }))).toContain('DUPLICATE_IN_MATCH');
  });

  it('E. over max matches/week -> warn', () => {
    const ms = Array.from({ length: 3 }, (_, i) => match('m' + i, '2026-10-2' + (6 + i), '20:00'));
    const r = run(ms[2], { allMatches: ms, assignments: [asg('a0', 'm0', 'Tú'), asg('a1', 'm1', 'Tú')], staff: staff('Tú', { maxMatchesPerWeek: 2 }) });
    expect(codes(r)).toContain('OVER_MAX_MATCHES');
    expect(r.level).toBe('warn');
  });

  it('E. hours above team average by > 30% -> warn', () => {
    const ms = Array.from({ length: 3 }, (_, i) => match('m' + i, '2026-10-2' + (6 + i), '20:00'));
    const r = run(ms[2], {
      allMatches: ms,
      assignments: [asg('a0', 'm0', 'Tú'), asg('a1', 'm1', 'Tú')],
      allStaff: [S, staff('An')],
    });
    expect(codes(r)).toContain('HIGH_WORKLOAD');
  });

  it('F. rest shorter than minRestHours -> warn', () => {
    const a = match('a', D, '18:00');
    const b = match('b', D, '21:00');
    const r = run(b, { allMatches: [a, b], assignments: [asg('x', 'a', 'Tú')], settings: { ...settings, minRestHours: 2 } });
    expect(codes(r)).toContain('SHORT_REST');
    expect(r.level).toBe('warn');
  });
});

describe('staffWorkload & suggestAssignments', () => {
  it('counts matches, hours and night matches in the week', () => {
    const ms = [match('a', D, '01:45'), match('b', D, '20:00', 150), match('c', '2026-11-05', '20:00')];
    const w = staffWorkload('Tú', weekStart(fromLocalInput(D, '12:00')), ms, [asg('1', 'a', 'Tú'), asg('2', 'b', 'Tú'), asg('3', 'c', 'Tú')]);
    expect(w).toEqual({ matches: 2, hours: 4.5, nightMatches: 1, highPriority: 0 });
  });

  it('suggests free staff with least hours and avoids busy ones', () => {
    const a = match('a', D, '20:00');
    const b = match('b', '2026-10-31', '20:00');
    const s = suggestAssignments({
      targets: [a, b],
      staff: [staff('Tú'), staff('An')],
      allMatches: [a, b],
      assignments: [],
      busySlots: [busy('Tú', D, '18:00', '23:00')],
      confirmations: [],
      settings,
    });
    expect(s.find((x) => x.matchId === 'a')?.staffId).toBe('An');
    expect(s.find((x) => x.matchId === 'b')?.staffId).toBe('Tú');
  });
});

describe('parallelLevel option', () => {
  const nl = (id: string, time: string) => ({ id, date: D, slotIndex: 0, time, status: 'draft', createdAt: T, updatedAt: T }) as never;
  const nt = (id: string) => ({ id: 't' + id, newsletterId: id, kind: 'script', staffId: 'Tú', createdAt: T, updatedAt: T }) as never;
  const setup = () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => match(id, D, '19:00'));
    return { a, b, c, base: { allMatches: [a, b, c], assignments: [asg('x', 'a', 'Tú'), asg('y', 'b', 'Tú')] } };
  };

  it('defaults to error and exposes structured counts', () => {
    const { c, base } = setup();
    const i = run(c, base).issues.find((x) => x.code === 'PARALLEL_EXCEEDED')!;
    expect(i.level).toBe('error');
    expect(i.details).toEqual({ count: 3, matches: 3, newsletters: 0 });
  });

  it('parallelLevel: warn downgrades; function receives counts and message text is irrelevant', () => {
    const { c, base } = setup();
    expect(run(c, { ...base, parallelLevel: 'warn' }).level).toBe('warn');
    const seen: unknown[] = [];
    const r = run(c, { ...base, parallelLevel: (k) => (seen.push(k), 'warn') });
    expect(seen).toEqual([{ count: 3, matches: 3, newsletters: 0 }]);
    expect(r.issues.find((x) => x.code === 'PARALLEL_EXCEEDED')!.level).toBe('warn');
  });

  it('merged mode: counts carry newsletters; level driven by counts', () => {
    const { c, base } = setup();
    const m = { ...base, newsletters: [nl('n1', '19:30')], newsletterTasks: [nt('n1')] };
    const i = run(c, { ...m, parallelLevel: (k) => (k.newsletters > 0 ? 'warn' : 'error') }).issues.find((x) => x.code === 'PARALLEL_EXCEEDED')!;
    expect(i.details).toEqual({ count: 4, matches: 3, newsletters: 1 });
    expect(i.level).toBe('warn');
  });
});
