import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { useDbStore } from '@/data/store';
import { fromLocalInput } from '@/lib/time';
import { COLLECTIONS } from '@/types';
import type { Match } from '@/types';
import { checkFor } from './ops';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const D = '2026-10-28';
const T = '2026-01-01T00:00:00.000Z';
const mk = (id: string, time: string): Match => ({
  id, competitionId: 'c', title: id, startAt: fromLocalInput(D, time), durationMin: 120, bufferBeforeMin: 0, bufferAfterMin: 0,
  channelIds: [], platformIds: [], requiredStaff: 1, priority: 'normal', status: 'scheduled', source: 'manual', createdAt: T, updatedAt: T,
});
let staffId = '';

beforeEach(() => {
  mem.clear();
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []])) as Record<string, unknown[]>;
  data.matches = []; data.assignments = []; data.newsletters = []; data.newsletterTasks = []; data.busySlots = [];
  staffId = s.staff![0].id;
  useDbStore.setState({ data: data as never, ready: true, actorId: staffId });
});

const addMatch = (id: string, time: string) => {
  const m = mk(id, time);
  useDbStore.setState((st) => ({ data: { ...st.data, matches: [...st.data.matches, m], assignments: [...st.data.assignments, { id: 'a' + id, matchId: id, staffId, roleId: 'r', status: 'published', hasConflict: false, createdAt: T, updatedAt: T }] } }) as never);
};
const addNl = (id: string, time: string) =>
  useDbStore.setState((st) => ({ data: { ...st.data,
    newsletters: [...st.data.newsletters, { id, date: D, slotIndex: 0, time, status: 'draft', createdAt: T, updatedAt: T }],
    newsletterTasks: [...st.data.newsletterTasks, { id: 't' + id, newsletterId: id, kind: 'script', staffId, createdAt: T, updatedAt: T }] } }) as never);

describe('checkFor merged parallel', () => {
  it('2 matches + 1 newsletter + new match -> Trùng 4 việc, warning only (not blocking)', () => {
    addMatch('m1', '19:00'); addMatch('m2', '19:00'); addNl('n1', '20:00');
    const r = checkFor(mk('m3', '19:30'), staffId)!;
    const i = r.issues.find((x) => x.code === 'PARALLEL_EXCEEDED')!;
    expect(i.message).toBe('Trùng 4 việc cùng khung giờ (3 trận, 1 bản tin)');
    expect(i.level).toBe('warn');
    expect(r.level).not.toBe('error');
  });
  it('1 match + 1 newsletter + new match -> Trùng 3 việc (2 trận, 1 bản tin)', () => {
    addMatch('m1', '19:00'); addNl('n1', '20:00');
    const r = checkFor(mk('m3', '19:30'), staffId)!;
    expect(r.issues.find((x) => x.code === 'PARALLEL_EXCEEDED')?.message).toBe('Trùng 3 việc cùng khung giờ (2 trận, 1 bản tin)');
  });
  it('pure match overlap keeps old error behaviour', () => {
    addMatch('m1', '19:00'); addMatch('m2', '19:00');
    const r = checkFor(mk('m3', '19:30'), staffId)!;
    expect(r.issues.find((x) => x.code === 'PARALLEL_EXCEEDED')?.level).toBe('error');
  });
});

describe('parallelLevelFor (structured counts)', () => {
  it('softens by newsletter count, independent of message wording', async () => {
    const { parallelLevelFor } = await import('./ops');
    expect(parallelLevelFor({ newsletters: 1 })).toBe('warn');
    expect(parallelLevelFor({ newsletters: 0 })).toBe('error');
  });
  it('checkFor level comes from details, not text', () => {
    addMatch('m1', '19:00'); addNl('n1', '20:00');
    addMatch('m2', '19:00');
    const i = checkFor(mk('m3', '19:30'), staffId)!.issues.find((x) => x.code === 'PARALLEL_EXCEEDED')!;
    expect(i.details?.newsletters).toBe(1);
    expect(i.level).toBe('warn');
  });
});
