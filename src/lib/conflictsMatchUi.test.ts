import { describe, expect, it } from 'vitest';
import type { Assignment, Match, Staff } from '@/types';
import { checkAssignment, MATCH_UI_RULES } from './conflicts';
import { fromLocalInput } from './time';

const T = '2026-01-01T00:00:00.000Z';
const settings = { maxParallelMatches: 2, minRestHours: 5, highWorkloadPct: 30 };
const person: Staff = {
  id: 's1', fullName: 's1', displayName: 's1', color: '#000', systemRole: 'producer', maxMatchesPerWeek: 1,
  status: 'active', preferredCompetitionIds: [], createdAt: T, updatedAt: T,
};
const mk = (id: string, time: string): Match => ({
  id, competitionId: 'c', title: id, startAt: fromLocalInput('2026-01-05', time), durationMin: 120,
  bufferBeforeMin: 0, bufferAfterMin: 0, channelIds: [], platformIds: [], requiredStaff: 1, priority: 'normal',
  status: 'scheduled', source: 'manual', createdAt: T, updatedAt: T,
});
const asg = (id: string, matchId: string): Assignment => ({
  id, matchId, staffId: 's1', roleId: 'main', status: 'published', hasConflict: false, createdAt: T, updatedAt: T,
});

function run(others: string[], opts: { rules?: typeof MATCH_UI_RULES; compact?: boolean } = {}) {
  const target = mk('t', '20:00');
  const all = [target, ...others.map((id) => mk(id, '20:00'))];
  return checkAssignment({
    match: target, staff: person, allMatches: all, assignments: others.map((id) => asg('a' + id, id)),
    busySlots: [], confirmations: [], settings, rules: opts.rules, compactMessages: opts.compact,
  });
}

describe('checkAssignment rules allow-list', () => {
  it('3 overlapping matches -> "Trùng 3 trận cùng khung giờ"', () => {
    const r = run(['a', 'b'], { rules: MATCH_UI_RULES, compact: true });
    expect(r.issues.map((i) => i.message)).toEqual(['Trùng 3 trận cùng khung giờ']);
    expect(r.issues[0].code).toBe('PARALLEL_EXCEEDED');
  });
  it('2 overlapping (within limit) shows nothing in matches UI', () => {
    expect(run(['a'], { rules: MATCH_UI_RULES, compact: true }).issues).toEqual([]);
  });
  it('default (Board callers) still produces the other warnings', () => {
    const codes = run(['a', 'b']).issues.map((i) => i.code);
    expect(codes).toContain('PARALLEL_EXCEEDED');
    expect(codes).toContain('UNCONFIRMED_WEEK');
    expect(codes).toContain('OVER_MAX_MATCHES');
  });
  it('busy slot is kept, UNCONFIRMED_WEEK/OVER_MAX/HIGH_WORKLOAD/SHORT_REST are dropped', () => {
    const target = mk('t', '20:00');
    const r = checkAssignment({
      match: target, staff: person, allMatches: [target, mk('n', '12:00')], assignments: [asg('an', 'n'), asg('an2', 'n')],
      busySlots: [{ id: 'b', staffId: 's1', startAt: target.startAt, endAt: fromLocalInput('2026-01-05', '22:00'), reason: 'x' } as never],
      confirmations: [], settings, rules: MATCH_UI_RULES, compactMessages: true,
    });
    expect(r.issues.map((i) => i.code)).toEqual(['BUSY_OVERLAP']);
  });
});
