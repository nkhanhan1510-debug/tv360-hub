import { describe, expect, it } from 'vitest';
import { buildSeed } from './seed';
import { formatVN } from '@/lib/time';

describe('seed', () => {
  const s = buildSeed();
  it('has 56 UNL matches with one published main assignment each', () => {
    expect(s.matches).toHaveLength(56);
    expect(s.assignments).toHaveLength(56);
    expect(s.assignments!.every((a) => a.status === 'published')).toBe(true);
  });
  it('first match is 25/09/2026 01:45 VN, Tú, TV360+ 5', () => {
    const m = s.matches![0];
    expect(formatVN(m.startAt, 'yyyy-MM-dd HH:mm')).toBe('2026-09-25 01:45');
    const a = s.assignments!.find((x) => x.matchId === m.id)!;
    expect(s.staff!.find((x) => x.id === a.staffId)!.displayName).toBe('Tú');
    expect(s.broadcastChannels!.find((c) => c.id === m.channelIds[0])!.name).toBe('TV360+ 5');
  });
  it('12 UNL stages, 6 staff, 6 competitions', () => {
    expect(s.stages).toHaveLength(12);
    expect(s.staff).toHaveLength(6);
    expect(s.competitions).toHaveLength(6);
  });
  it('seeds 5 poster types and 2 newsletter types', () => {
    expect(s.posterTypes!.map((t) => t.name)).toEqual(['Fact/News', 'Lịch thi đấu', 'Trước trận', 'Quotes', 'Content']);
    expect(s.newsletterTypes!.map((t) => t.name)).toEqual(['Bản tin bóng đá quốc tế', 'Bản tin bóng đá Việt Nam']);
    expect(s.appSettings![0].newsletter).toEqual({ defaultSlots: ['07:00', '17:00'], durationMin: 60 });
  });
  it('seeds the 4 highlight roles with codes', () => {
    const codes = s.assignmentRoles!.map((r) => r.code).filter(Boolean);
    expect(codes).toEqual(['main', 'support', 'hl_cut', 'km_fbyt', 'poster', 'km_tiktok']);
    expect(s.assignmentRoles!.find((r) => r.code === 'hl_cut')!.name).toBe('Cut highlight');
  });
});
