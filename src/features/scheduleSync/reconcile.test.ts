import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { fromLocalInput } from '@/lib/time';
import { COLLECTIONS } from '@/types';
import type { Match } from '@/types';
import { applyPlan, syncRows } from './apply';
import { reconcile } from './reconcile';
import { isLockedByOtherRun, runScheduleSync, SOFT_LOCK_MS, useSyncStatus } from './runSync';
import { makeSyncKey } from './syncKey';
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
    meta: { 'Giải đấu': competition },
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
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
  useSyncStatus.setState({ running: false, lastRunAt: null, result: null, error: null, skipped: [], inferredCount: 0 });
}
const sheetMatches = () => db.list('matches').filter((m) => m.source === 'sheet');
const run = (rows: ParsedScheduleRow[], now?: string) => syncRows(rows, undefined, now);

describe('reconcile + apply', () => {
  beforeEach(load);

  it('creates matches and auto-creates competition/participants', () => {
    const r = run([mkRow()]);
    expect(r).toMatchObject({ created: 1, updated: 0 });
    const m = sheetMatches()[0];
    expect(m.syncKey).toBeTruthy();
    expect(m.sheetRow).toBe(10);
    const comp = db.get('competitions', m.competitionId)!;
    expect(comp.name).toBe('Giải Mới');
    expect(db.get('sports', comp.sportId)!.name).toBe('Bóng đá');
    expect(m.homeParticipantId).toBeTruthy();
  });

  it('maps F1 to motorsport and Futsal to futsal sports', () => {
    run([mkRow({ competition: 'Formula 1 Test', title: 'Phiên đua 1' }), mkRow({ competition: 'Futsal VN', title: 'X vs Y' })]);
    const sportName = (t: string) => db.get('sports', db.get('competitions', sheetMatches().find((m) => m.title === t)!.competitionId)!.sportId)!.name;
    expect(sportName('Phiên đua 1')).toMatch(/Formula 1|Đua xe/);
    expect(sportName('X vs Y')).toBe('Futsal');
  });

  it('time edit keeps the same match', () => {
    run([mkRow()]);
    const id = sheetMatches()[0].id;
    const r = run([mkRow({ time: '20:30' })]);
    expect(r).toMatchObject({ created: 0, updated: 1 });
    expect(sheetMatches()).toHaveLength(1);
    expect(sheetMatches()[0].id).toBe(id);
    expect(sheetMatches()[0].startAt).toBe(fromLocalInput('2026-03-01', '20:30'));
  });

  it('date edit matches via +-7d fallback', () => {
    run([mkRow()]);
    const id = sheetMatches()[0].id;
    const r = run([mkRow({ date: '2026-03-04' })]);
    expect(r).toMatchObject({ created: 0, updated: 1, missing: 0 });
    expect(sheetMatches()[0].id).toBe(id);
    expect(sheetMatches()[0].syncKey).toBe(makeSyncKey('Giải Mới', '2026-03-04', 'Alpha vs Beta'));
  });

  it('date edit beyond 7 days creates a new match and flags the old one', () => {
    run([mkRow()]);
    expect(run([mkRow({ date: '2026-03-20' })])).toMatchObject({ created: 1, missing: 1 });
  });

  it('removed row -> sheetMissingAt, never deleted; returning row restores', () => {
    run([mkRow(), mkRow({ title: 'C vs D' })]);
    const r1 = run([mkRow({ title: 'C vs D' })], '2026-03-02T00:00:00.000Z');
    expect(r1.missing).toBe(1);
    const gone = sheetMatches().find((m) => m.title === 'Alpha vs Beta')!;
    expect(gone.sheetMissingAt).toBe('2026-03-02T00:00:00.000Z');
    expect(sheetMatches()).toHaveLength(2);
    const r2 = run([mkRow(), mkRow({ title: 'C vs D' })]);
    expect(r2.restored).toBe(1);
    expect(db.get('matches', gone.id)!.sheetMissingAt).toBeNull();
  });

  it('empty read does not flag everything missing', () => {
    run([mkRow()]);
    expect(run([]).missing).toBe(0);
  });

  it('priorityOverride, priority and assignments survive sync', () => {
    run([mkRow()]);
    const m = sheetMatches()[0];
    db.update('matches', m.id, { priorityOverride: 'big', priority: 'high' });
    const role = db.list('assignmentRoles')[0];
    const a = db.insert('assignments', { matchId: m.id, staffId: db.list('staff')[0].id, roleId: role.id, status: 'published' } as never);
    run([mkRow({ time: '21:00', hot: true })]);
    const after = db.get('matches', m.id)!;
    expect(after.priorityOverride).toBe('big');
    expect(after.priority).toBe('high');
    expect(after.sheetHot).toBe(true);
    expect(db.get('assignments', a.id)).toBeTruthy();
  });

  it('hotKnown=false never touches sheetHot', () => {
    run([mkRow({ hot: true })]);
    syncRows([mkRow({ hot: false })], { hotKnown: false });
    expect(sheetMatches()[0].sheetHot).toBe(true);
  });

  it('applying twice is idempotent: second run writes nothing', () => {
    const rows = [mkRow(), mkRow({ title: 'C vs D', hot: true })];
    run(rows);
    const plan = reconcile(db.list('matches'), db.list('competitions'), rows);
    expect(plan).toMatchObject({ creates: [], updates: [], missing: [], restored: [], unchanged: 2 });
    const before = JSON.stringify(db.list('matches'));
    expect(applyPlan(plan)).toEqual({ created: 0, updated: 0, missing: 0, restored: 0 });
    expect(JSON.stringify(db.list('matches'))).toBe(before);
  });

  it('persists dateInferred, stays idempotent, and clears it once the date is real', () => {
    const rows = [mkRow({ dateInferred: true })];
    run(rows);
    expect(sheetMatches()[0].sheetMeta?.dateInferred).toBe('true');
    expect(reconcile(db.list('matches'), db.list('competitions'), rows)).toMatchObject({ updates: [], unchanged: 1 });
    run([mkRow()]);
    expect(sheetMatches()[0].sheetMeta).toEqual({ 'Giải đấu': 'Giải Mới' });
    expect(reconcile(db.list('matches'), db.list('competitions'), [mkRow()]).updates).toEqual([]);
  });

  it('duplicate keys in the sheet are created once', () => {
    expect(run([mkRow(), mkRow({ sheetRow: 11 })]).created).toBe(1);
  });

  it('never flags non-sheet matches as missing', () => {
    run([mkRow()]);
    const m = sheetMatches()[0];
    db.update('matches', m.id, { source: 'manual' } as Partial<Match>);
    const plan = reconcile(db.list('matches'), db.list('competitions'), [mkRow({ title: 'Z vs W' })]);
    expect(plan.missing).toEqual([]);
  });
});

describe('runScheduleSync', () => {
  beforeEach(load);
  const csv =
    'STT,Giải đấu,Vòng,Trận,Ngày,Thứ,Thời gian bắt đầu,Thời gian kết thúc\n1,Giải Mới,V1,A vs B,1/3/2026,CN,19:00,21:00\n2,Giải Mới,V1,thiếu giờ,1/3/2026,CN,,\n';
  const fetchImpl = (async () => ({ ok: true, text: async () => csv })) as unknown as typeof fetch;
  const cfg = { sheetId: 'x' };

  it('does nothing without sheet id', async () => {
    expect(await runScheduleSync({ config: {}, fetchImpl })).toBeNull();
  });

  it('syncs via gviz, records settings and skipped rows; soft lock skips, force bypasses', async () => {
    const now = Date.parse('2026-03-01T10:00:00Z');
    const r = await runScheduleSync({ config: cfg, fetchImpl, now: () => now });
    expect(r?.created).toBe(1);
    expect(useSyncStatus.getState().skipped).toHaveLength(1);
    expect(db.settings().scheduleSync?.lastRunAt).toBe(new Date(now).toISOString());
    expect(isLockedByOtherRun(now + SOFT_LOCK_MS - 1)).toBe(true);
    expect(await runScheduleSync({ config: cfg, fetchImpl, now: () => now + 1000 })).toBeNull();
    const again = await runScheduleSync({ config: cfg, fetchImpl, now: () => now + 1000, force: true });
    expect(again).toMatchObject({ created: 0, updated: 0, missing: 0, restored: 0 });
    expect(await runScheduleSync({ config: cfg, fetchImpl, now: () => now + SOFT_LOCK_MS + 5000 })).not.toBeNull();
  });

  it('reports fetch errors without throwing', async () => {
    const bad = (async () => ({ ok: false, status: 500 })) as unknown as typeof fetch;
    expect(await runScheduleSync({ config: cfg, fetchImpl: bad })).toBeNull();
    expect(useSyncStatus.getState().error).toMatch(/500/);
    expect(useSyncStatus.getState().running).toBe(false);
  });
});
