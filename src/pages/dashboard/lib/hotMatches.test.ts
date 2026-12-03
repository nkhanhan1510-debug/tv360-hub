import { describe, expect, it } from 'vitest';
import type { Assignment, AssignmentRole, ContentLink, Match } from '@/types';
import { buildHotItems, filterHotUpcoming } from './hotMatches';

const NOW = new Date('2026-11-29T10:00:00.000Z');
const H = 3_600_000;
const at = (h: number) => new Date(NOW.getTime() + h * H).toISOString();

const mk = (id: string, startH: number, extra: Partial<Match> = {}): Match =>
  ({ id, title: id, startAt: at(startH), durationMin: 120, status: 'scheduled', priority: 'big', competitionId: 'c1', ...extra }) as Match;

describe('filterHotUpcoming', () => {
  it('keeps hot matches in [now, now+3d], sorted by start', () => {
    const list = [mk('late', 60), mk('soon', 2), mk('far', 80), mk('past', -10)];
    expect(filterHotUpcoming(list, NOW).map((m) => m.id)).toEqual(['soon', 'late']);
  });
  it('keeps a hot match that is currently running', () => {
    expect(filterHotUpcoming([mk('live', -1)], NOW).map((m) => m.id)).toEqual(['live']);
  });
  it('excludes non-hot, cancelled and sheet-missing matches', () => {
    const list = [
      mk('normal', 3, { priority: 'normal' }),
      mk('cancelled', 3, { status: 'cancelled' }),
      mk('missing', 3, { sheetMissingAt: at(0) }),
      mk('ok', 3),
      mk('override', 4, { priority: 'normal', priorityOverride: 'big' }),
    ];
    expect(filterHotUpcoming(list, NOW).map((m) => m.id)).toEqual(['ok', 'override']);
  });
});

describe('buildHotItems', () => {
  const roles = [
    { id: 'r1', code: 'hl_cut' },
    { id: 'r2', code: 'km_fbyt' },
    { id: 'r3', code: 'poster' },
    { id: 'r4', code: 'km_tiktok' },
  ] as AssignmentRole[];
  const asg = (roleId: string): Assignment => ({ id: 'a' + roleId, matchId: 'm', roleId, status: 'confirmed' }) as unknown as Assignment;
  const link = (slot: string, url = 'https://x', ownerId = 'm'): ContentLink =>
    ({ id: slot + ownerId, ownerType: 'match', ownerId, slot, url }) as ContentLink;

  it('computes missing roles, link count and status', () => {
    const [item] = buildHotItems([mk('m', 1)], [asg('r1')], roles, [link('a'), link('b'), link('c', ''), link('d', 'https://x', 'other')], NOW);
    expect(item.missing).toEqual(['km_fbyt', 'poster', 'km_tiktok']);
    expect(item.linkCount).toBe(2);
    expect(item.status).toBe('upcoming');
  });
});
