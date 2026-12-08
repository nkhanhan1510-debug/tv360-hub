import { describe, expect, it } from 'vitest';
import { buildRetentionBackup, retentionBackupFileName } from './retentionBackup';

const b = (id: string, x: object = {}) => ({ id, createdAt: '', updatedAt: '', ...x });

describe('buildRetentionBackup', () => {
  const state = {
    matches: [
      b('m-sep', { startAt: '2026-09-30T16:59:00Z' }), // 30/09 23:59 VN
      b('m-oct', { startAt: '2026-09-30T17:30:00Z' }), // 01/10 00:30 VN
    ],
    assignments: [b('a1', { matchId: 'm-sep' }), b('a2', { matchId: 'm-oct' })],
    matchAdBrands: [b('mb1', { matchId: 'm-sep' }), b('mb2', { matchId: 'm-oct' })],
    newsletters: [b('n-sep', { date: '2026-09-15' }), b('n-oct', { date: '2026-10-01' })],
    newsletterTasks: [b('nt1', { newsletterId: 'n-sep' }), b('nt2', { newsletterId: 'n-oct' })],
    newsletterClips: [b('c1', { newsletterId: 'n-sep' })],
    newsletterAdBrands: [b('nb1', { newsletterId: 'n-sep' })],
    posters: [b('p-sep', { publishDate: '2026-09-02' }), b('p-oct', { publishDate: '2026-10-02' })],
    contentLinks: [
      b('l1', { ownerType: 'match', ownerId: 'm-sep' }),
      b('l2', { ownerType: 'match', ownerId: 'm-oct' }),
      b('l3', { ownerType: 'clip', ownerId: 'c1' }),
      b('l4', { ownerType: 'poster', ownerId: 'p-sep' }),
      b('l5', { ownerType: 'newsletter', ownerId: 'n-oct', publishedAt: '2026-09-20' }),
    ],
  };
  const ids = (a: { id: string }[]) => a.map((x) => x.id).sort();

  it('picks rows of the VN month', () => {
    const out = buildRetentionBackup(state as never, { year: 2026, month: 9 }, '2026-10-01', new Date('2026-12-01T00:00:00Z'));
    expect(out.month).toBe('2026-09');
    expect(ids(out.data.matches)).toEqual(['m-sep']);
    expect(ids(out.data.assignments)).toEqual(['a1']);
    expect(ids(out.data.matchAdBrands)).toEqual(['mb1']);
    expect(ids(out.data.newsletters)).toEqual(['n-sep']);
    expect(ids(out.data.newsletterTasks)).toEqual(['nt1']);
    expect(ids(out.data.posters)).toEqual(['p-sep']);
    expect(ids(out.data.contentLinks)).toEqual(['l1', 'l3', 'l4', 'l5']);
    expect(out.counts.matches).toBe(1);
  });

  it('puts 17:30Z on 30/09 into October', () => {
    const out = buildRetentionBackup(state as never, { year: 2026, month: 10 }, '2026-11-01');
    expect(ids(out.data.matches)).toEqual(['m-oct']);
  });

  it('file name', () => expect(retentionBackupFileName({ year: 2026, month: 9 })).toBe('SAOLUU_T9_2026.json'));
});
