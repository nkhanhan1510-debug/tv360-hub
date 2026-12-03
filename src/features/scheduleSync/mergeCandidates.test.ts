import { beforeEach, describe, expect, it } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { COLLECTIONS } from '@/types';
import type { Match } from '@/types';
import { findMergeCandidates, indexMergeCandidates, mergeMatches, titleSimilarity } from './mergeCandidates';

const base = (o: Partial<Match> = {}): Match =>
  ({
    id: 'x', createdAt: '', updatedAt: '', competitionId: 'c1', title: 'Borussia Dortmund vs Bayern', startAt: '2026-03-01T12:00:00.000Z',
    durationMin: 120, bufferBeforeMin: 0, bufferAfterMin: 0, channelIds: [], platformIds: [], requiredStaff: 1, priority: 'normal',
    status: 'scheduled', source: 'sheet', sheetMissingAt: null, ...o,
  }) as Match;

const oldM = (o: Partial<Match> = {}) => base({ id: 'old', title: 'Borussia Dortmud vs Bayern', sheetMissingAt: '2026-03-02T00:00:00.000Z', ...o });
const newM = (o: Partial<Match> = {}) => base({ id: 'new', ...o });

describe('findMergeCandidates', () => {
  it('finds a 1-letter typo', () => {
    const r = findMergeCandidates(newM(), [oldM(), newM()]);
    expect(r.map((c) => c.match.id)).toEqual(['old']);
    expect(r[0].similarity).toBeGreaterThan(0.9);
  });
  it('ignores accents/case/punctuation', () => {
    expect(titleSimilarity('Bayern  München - X', 'bayern munchen x')).toBeGreaterThanOrEqual(0.9);
  });
  it('not found for different teams', () => {
    expect(findMergeCandidates(newM(), [oldM({ title: 'Real Madrid vs Barcelona' })])).toEqual([]);
  });
  it('not found for another competition', () => {
    expect(findMergeCandidates(newM(), [oldM({ competitionId: 'c2' })])).toEqual([]);
  });
  it('not found 3 days apart', () => {
    expect(findMergeCandidates(newM(), [oldM({ startAt: '2026-03-04T12:00:00.000Z' })])).toEqual([]);
  });
  it('not found when the other match is not missing, and sorted by similarity', () => {
    expect(findMergeCandidates(newM(), [oldM({ sheetMissingAt: null })])).toEqual([]);
    const r = findMergeCandidates(newM(), [oldM({ id: 'a', title: 'Borussia Dortmud vs Bayrn' }), oldM({ id: 'b' })]);
    expect(r.map((c) => c.match.id)).toEqual(['b', 'a']);
  });
  it('indexMergeCandidates maps live matches only', () => {
    const idx = indexMergeCandidates([oldM(), newM()]);
    expect([...idx.keys()]).toEqual(['new']);
  });
});

describe('mergeMatches', () => {
  beforeEach(() => {
    const s = buildSeed();
    const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
    data.matches = [oldM({ priorityOverride: 'big', publishedAt: '2026-03-01T00:00:00.000Z', publishedBy: 's1' }), newM()];
    data.assignments = [
      { id: 'a1', matchId: 'old', staffId: 's1', roleId: 'r1', status: 'draft', hasConflict: false },
      { id: 'a2', matchId: 'old', staffId: 's2', roleId: 'r1', status: 'draft', hasConflict: false },
      { id: 'a3', matchId: 'new', staffId: 's1', roleId: 'r1', status: 'draft', hasConflict: false },
    ];
    data.contentLinks = [
      { id: 'l1', ownerType: 'match', ownerId: 'old', slot: 'clip', url: 'u1', platform: 'other' },
      { id: 'l2', ownerType: 'match', ownerId: 'old', slot: 'full', url: 'u2', platform: 'other' },
      { id: 'l3', ownerType: 'match', ownerId: 'new', slot: 'full', url: 'u3', platform: 'other' },
    ];
    useDbStore.setState({ data: data as never, ready: true, actorId: 's1' });
  });

  it('moves assignments/links, handles conflicts, copies fields, deletes old', () => {
    const r = mergeMatches('old', 'new');
    expect(r).toEqual({ movedAssignments: 1, skippedAssignments: 1, movedLinks: 1, linkConflicts: ['full'] });
    expect(db.get('assignments', 'a2')?.matchId).toBe('new');
    expect(db.list('assignments').some((a) => a.id === 'a1')).toBe(false);
    expect(db.get('contentLinks', 'l1')?.ownerId).toBe('new');
    expect(db.get('contentLinks', 'l3')?.url).toBe('u3');
    expect(db.list('contentLinks').some((l) => l.id === 'l2')).toBe(false);
    const into = db.get('matches', 'new')!;
    expect(into.priorityOverride).toBe('big');
    expect(into.publishedAt).toBe('2026-03-01T00:00:00.000Z');
    expect(db.get('matches', 'old')).toBeUndefined();
  });

  it('keeps target priorityOverride when set', () => {
    db.update('matches', 'new', { priorityOverride: 'normal' });
    mergeMatches('old', 'new');
    expect(db.get('matches', 'new')?.priorityOverride).toBe('normal');
  });
});
