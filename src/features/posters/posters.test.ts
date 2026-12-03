import { describe, expect, it } from 'vitest';
import type { ContentLink, Match, Poster } from '@/types';
import { filterPosters, POSTER_LINK_SLOTS, resultPosters } from './index';

const p = (o: Partial<Poster> = {}): Poster =>
  ({ id: 'p1', typeId: 't1', title: 'x', publishDate: '2026-03-02', ...o }) as Poster;
const m = (o: Partial<Match> = {}): Match =>
  ({ id: 'm1', competitionId: 'c1', title: 'A-B', startAt: '2026-03-01T10:00:00.000Z', durationMin: 120, ...o }) as Match;
const l = (o: Partial<ContentLink> = {}): ContentLink =>
  ({ id: 'l1', ownerType: 'match', ownerId: 'm1', slot: 'poster_result', url: 'https://x.com/a', ...o }) as ContentLink;

describe('POSTER_LINK_SLOTS', () => {
  it('lists the platform slots', () =>
    expect([...POSTER_LINK_SLOTS]).toEqual(['facebook', 'instagram', 'tiktok', 'youtube', 'threads', 'other']));
});

describe('filterPosters', () => {
  const all = [
    p({ id: 'a', typeId: 't1', competitionId: 'c1', designerId: 'd1', publishDate: '2026-03-01' }),
    p({ id: 'b', typeId: 't2', competitionId: 'c1', designerId: 'd2', publishDate: '2026-03-05' }),
    p({ id: 'c', typeId: 't1', competitionId: 'c2', designerId: 'd1', publishDate: '2026-03-10' }),
  ];
  const ids = (f: Parameters<typeof filterPosters>[1]) => filterPosters(all, f).map((x) => x.id);
  it('empty filter returns all', () => expect(ids({})).toEqual(['a', 'b', 'c']));
  it('by type', () => expect(ids({ typeId: 't1' })).toEqual(['a', 'c']));
  it('by competition', () => expect(ids({ competitionId: 'c1' })).toEqual(['a', 'b']));
  it('by designer', () => expect(ids({ designerId: 'd2' })).toEqual(['b']));
  it('date range is inclusive', () => expect(ids({ from: '2026-03-01', to: '2026-03-05' })).toEqual(['a', 'b']));
  it('open-ended ranges', () => {
    expect(ids({ from: '2026-03-05' })).toEqual(['b', 'c']);
    expect(ids({ to: '2026-03-01' })).toEqual(['a']);
  });
  it('combines filters with AND', () => expect(ids({ typeId: 't1', competitionId: 'c1', from: '2026-03-01', to: '2026-03-04' })).toEqual(['a']));
  it('does not mutate input', () => {
    const copy = [...all];
    filterPosters(all, { typeId: 't1' });
    expect(all).toEqual(copy);
  });
});

describe('resultPosters', () => {
  it('only poster_result slot of match owners with a url', () => {
    const links = [
      l(),
      l({ id: 'l2', slot: 'hl_youtube' }),
      l({ id: 'l3', ownerType: 'poster' }),
      l({ id: 'l4', url: '  ' }),
    ];
    expect(resultPosters(links, [m()]).map((r) => r.link.id)).toEqual(['l1']);
  });
  it('drops links whose match is missing', () => expect(resultPosters([l({ ownerId: 'zz' })], [m()])).toEqual([]));
  it('uses VN date for range (18:00Z = next day in VN)', () => {
    const match = m({ startAt: '2026-03-01T18:00:00.000Z' });
    expect(resultPosters([l()], [match], { from: '2026-03-02', to: '2026-03-02' })).toHaveLength(1);
    expect(resultPosters([l()], [match], { from: '2026-03-01', to: '2026-03-01' })).toHaveLength(0);
  });
  it('filters by competition and sorts newest match first', () => {
    const ms = [m({ id: 'm1' }), m({ id: 'm2', startAt: '2026-03-03T10:00:00.000Z' }), m({ id: 'm3', competitionId: 'c2' })];
    const ls = [l({ id: 'a', ownerId: 'm1' }), l({ id: 'b', ownerId: 'm2' }), l({ id: 'c', ownerId: 'm3' })];
    expect(resultPosters(ls, ms, { competitionId: 'c1' }).map((r) => r.link.id)).toEqual(['b', 'a']);
  });
});
