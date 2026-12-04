import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { fromLocalInput } from '@/lib/time';
import { COLLECTIONS } from '@/types';
import { planSync, syncRows } from './apply';
import { acquireDbLock, releaseDbLock } from './lock';
import { isLockedByOtherRun, runScheduleSync, useSyncStatus } from './runSync';
import { parseTabs } from './sheetTabs';
import { makeSyncKey } from './syncKey';
import { getIgnoredKeys, ignoreSyncKey } from './tombstone';
import { readSyncSettings } from './syncState';
import type { ParsedScheduleRow } from './types';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const mkRow = (o: Partial<ParsedScheduleRow> = {}): ParsedScheduleRow => {
  const competition = o.competition ?? 'Giải Mới';
  const title = o.title ?? 'Alpha vs Beta';
  const date = o.date ?? '2026-03-01';
  const time = o.time ?? '19:00';
  return {
    sheetRow: 10,
    competition,
    title,
    home: 'Alpha',
    away: 'Beta',
    date,
    time,
    startAt: fromLocalInput(date, time),
    durationMin: 120,
    hot: false,
    meta: { 'Giải đấu': competition, __sheet: 'T3' },
    syncKey: makeSyncKey(competition, date, title),
    ...o,
  };
};

function load() {
  mem.clear();
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
  data.matches = [];
  data.assignments = [];
  data.contentLinks = [];
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
  useSyncStatus.setState({ running: false, lastRunAt: null, result: null, error: null, skipped: [], inferredCount: 0 });
}
const sheetMatches = () => db.list('matches').filter((m) => m.source === 'sheet');

describe('fallback restriction', () => {
  beforeEach(load);

  it('F1 weekly session one week later is a NEW match; old match keeps its data', () => {
    syncRows([mkRow({ competition: 'Formula 1', title: 'Phiên đua tập 1', date: '2026-03-13' })]);
    const old = sheetMatches()[0];
    db.update('matches', old.id, { publishedAt: '2026-03-10T00:00:00.000Z' });
    const p = planSync([mkRow({ competition: 'Formula 1', title: 'Phiên đua tập 1', date: '2026-03-20' })]);
    expect(p.creates).toHaveLength(1);
    expect(p.updates).toEqual([]);
  });

  it('F1 weekly, both rows present: second is created, first untouched', () => {
    const a = mkRow({ competition: 'Formula 1', title: 'Phiên đua tập 1', date: '2026-03-13' });
    const b = mkRow({ competition: 'Formula 1', title: 'Phiên đua tập 1', date: '2026-03-20' });
    syncRows([a]);
    const p = planSync([a, b]);
    expect(p.creates).toEqual([b]);
    expect(p.updates).toEqual([]);
  });

  it('home/away legs a week apart are not merged', () => {
    const leg1 = mkRow({ date: '2026-03-01' });
    const leg2 = mkRow({ date: '2026-03-08' });
    syncRows([leg1]);
    const p = planSync([leg1, leg2]);
    expect(p.creates).toHaveLength(1);
    expect(p.updates).toEqual([]);
  });

  it('match with content links is not a fallback candidate', () => {
    syncRows([mkRow()]);
    const m = sheetMatches()[0];
    db.insert('contentLinks', { ownerType: 'match', ownerId: m.id, slot: 'highlight', url: 'https://x.y', platform: 'youtube' } as never);
    expect(planSync([mkRow({ date: '2026-03-04' })]).creates).toHaveLength(1);
  });

  it('ambiguous (two candidates) creates new', () => {
    syncRows([mkRow({ date: '2026-03-01' }), mkRow({ date: '2026-03-03' })]);
    expect(planSync([mkRow({ date: '2026-03-05' })]).creates).toHaveLength(1);
  });

  it('single unlinked unpublished absent candidate still matches (date edit)', () => {
    syncRows([mkRow()]);
    const p = planSync([mkRow({ date: '2026-03-04' })]);
    expect(p.creates).toEqual([]);
    expect(p.updates).toHaveLength(1);
  });
});

describe('missing only for parsed tabs', () => {
  beforeEach(load);
  it('does not flag matches whose tab was not parsed', () => {
    syncRows([mkRow({ meta: { __sheet: 'T3' } }), mkRow({ title: 'C vs D', meta: { __sheet: 'T4' } })]);
    const p = planSync([mkRow({ title: 'E vs F', meta: { __sheet: 'T3' } })], { activeTabs: new Set(['T3']) });
    expect(p.missing.map((id) => db.get('matches', id)!.title)).toEqual(['Alpha vs Beta']);
  });
  it('parseTabs exposes parsed tab titles', () => {
    const r = parseTabs([{ title: 'Lịch trực thể thao tháng 1', grid: [[{ text: 'x', yellow: false }]] }]);
    expect(r.parsedTabs).toEqual([]);
    expect(r.ignoredTabs).toEqual(['Lịch trực thể thao tháng 1']);
  });
});

describe('duplicates and tombstones', () => {
  beforeEach(load);
  it('duplicate keys are reported in plan.duplicates', () => {
    const p = planSync([mkRow(), mkRow({ sheetRow: 11 })]);
    expect(p.creates).toHaveLength(1);
    expect(p.duplicates.map((r) => r.sheetRow)).toEqual([11]);
  });
  it('ignored syncKey is never created', () => {
    const r = mkRow();
    ignoreSyncKey(r.syncKey);
    ignoreSyncKey(r.syncKey);
    expect(getIgnoredKeys()).toEqual([r.syncKey]);
    expect(syncRows([r]).created).toBe(0);
    expect(sheetMatches()).toHaveLength(0);
  });
  it('hard-deleted match stays gone once tombstoned', () => {
    syncRows([mkRow()]);
    const m = sheetMatches()[0];
    db.remove('matches', m.id);
    ignoreSyncKey(m.syncKey);
    expect(syncRows([mkRow()]).created).toBe(0);
  });
});

describe('dedupe on insert', () => {
  beforeEach(load);
  it('reuses competition/participants by normalized name', () => {
    syncRows([mkRow({ competition: 'Giải Race' })]);
    const sportId = db.list('competitions').find((c) => c.name === 'Giải Race')!.sportId;
    syncRows([mkRow({ competition: 'giải  race', title: 'X vs Y', date: '2026-03-02', home: 'ALPHA' })]);
    expect(db.list('competitions').filter((c) => c.name.toLowerCase().includes('giải') && c.name.toLowerCase().includes('race'))).toHaveLength(1);
    expect(db.list('participants').filter((p) => p.sportId === sportId && p.name.toLowerCase() === 'alpha')).toHaveLength(1);
  });
});

describe('db lock', () => {
  beforeEach(load);
  it('acquire writes marker, others blocked, release clears', () => {
    const now = Date.parse('2026-03-01T10:00:00Z');
    expect(acquireDbLock('A', now)).toBe(true);
    expect(readSyncSettings().runId).toBe('A');
    expect(acquireDbLock('B', now + 1000)).toBe(false);
    expect(isLockedByOtherRun(now + 1000)).toBe(true);
    releaseDbLock('A', 'ok');
    expect(readSyncSettings().runId).toBeNull();
    expect(readSyncSettings().lastResult).toBe('ok');
  });
  it('stale running marker expires', () => {
    const now = Date.parse('2026-03-01T10:00:00Z');
    acquireDbLock('A', now);
    expect(acquireDbLock('B', now + 10 * 60_000)).toBe(true);
  });
  it('release by non-owner is a no-op', () => {
    acquireDbLock('A', Date.now());
    releaseDbLock('B', 'x');
    expect(readSyncSettings().runId).toBe('A');
  });

  const hdr = 'STT,Giải đấu,Vòng,Trận,Ngày,Thứ,Thời gian bắt đầu,Thời gian kết thúc\n';
  const row = '1,Giải Mới,V1,A vs B,1/3/2026,CN,19:00,21:00\n';
  const fetchOf = (csv: string) => (async () => ({ ok: true, text: async () => csv })) as unknown as typeof fetch;

  it('run is skipped even with force when another run holds the marker', async () => {
    const now = Date.parse('2026-03-01T10:00:00Z');
    acquireDbLock('other', now);
    expect(await runScheduleSync({ config: { sheetId: 'x' }, fetchImpl: fetchOf(hdr + row), now: () => now + 500, force: true })).toBeNull();
    expect(sheetMatches()).toHaveLength(0);
  });
  it('run releases marker afterwards', async () => {
    const now = Date.parse('2026-03-01T10:00:00Z');
    await runScheduleSync({ config: { sheetId: 'x' }, fetchImpl: fetchOf(hdr + row), now: () => now });
    expect(readSyncSettings().runId ?? null).toBeNull();
    expect(sheetMatches()).toHaveLength(1);
  });
  it('duplicate rows surface in skipped as "Trùng dòng"', async () => {
    await runScheduleSync({ config: { sheetId: 'x' }, fetchImpl: fetchOf(hdr + row + row), now: () => Date.parse('2026-03-01T10:00:00Z') });
    expect(useSyncStatus.getState().skipped.map((s) => s.reason)).toContain('Trùng dòng');
  });
});
