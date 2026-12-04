import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { fromLocalInput } from '@/lib/time';
import { COLLECTIONS } from '@/types';
import { applyPlan, planSync } from './apply';
import { mergeMatches } from './mergeCandidates';
import { sameJson } from './reconcile';
import { makeSyncKey } from './syncKey';
import { writeSyncSettings } from './syncState';
import type { ParsedScheduleRow } from './types';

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
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
  data.matches = [];
  data.assignments = [];
  data.contentLinks = [];
  data.activityLogs = [];
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
}

const sync = (rows: ParsedScheduleRow[]) => applyPlan(planSync(rows));
const syncLogs = () => db.list('activityLogs').filter((l) => l.action === 'sync');

function spyWrites() {
  return {
    insert: vi.spyOn(db, 'insert'),
    insertMany: vi.spyOn(db, 'insertMany'),
    update: vi.spyOn(db, 'update'),
    updateMany: vi.spyOn(db, 'updateMany'),
    log: vi.spyOn(db, 'logActivity'),
    legacyLog: vi.spyOn(db, 'log'),
  };
}

describe('bulk sync writes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    load();
  });

  it('second sync on unchanged data writes nothing and logs nothing', () => {
    const rows = [mkRow(), mkRow({ title: 'C vs D' })];
    sync(rows);
    const spies = spyWrites();
    const before = db.list('activityLogs').length;
    const r = sync(rows);
    expect(r).toMatchObject({ created: 0, updated: 0, missing: 0, restored: 0 });
    expect(spies.insert).not.toHaveBeenCalled();
    expect(spies.update).not.toHaveBeenCalled();
    expect(spies.log).not.toHaveBeenCalled();
    expect(spies.legacyLog).not.toHaveBeenCalled();
    expect(spies.insertMany.mock.calls.every((c) => (c[1] as unknown[]).length === 0)).toBe(true);
    expect(spies.updateMany.mock.calls.every((c) => (c[1] as unknown[]).length === 0)).toBe(true);
    expect(db.list('activityLogs').length).toBe(before);
  });

  it('one changed start time -> one updateMany with one patch holding only startAt, one summary log', () => {
    sync([mkRow(), mkRow({ title: 'C vs D' })]);
    const spies = spyWrites();
    const r = sync([mkRow({ time: '20:00', startAt: fromLocalInput('2026-03-01', '20:00') }), mkRow({ title: 'C vs D' })]);
    expect(r.updated).toBe(1);
    const calls = spies.updateMany.mock.calls.filter((c) => (c[1] as unknown[]).length > 0);
    expect(calls).toHaveLength(1);
    const items = calls[0][1] as unknown as { id: string; patch: Record<string, unknown> }[];
    expect(items).toHaveLength(1);
    expect(Object.keys(items[0].patch)).toEqual(['startAt']);
    expect(spies.log).toHaveBeenCalledTimes(1);
    expect(syncLogs()).toHaveLength(2);
    expect(syncLogs().at(-1)?.note).toContain('1 cập nhật');
  });

  it('600 new rows -> insertMany for matches, no per-row insert, no per-row logs, one summary log', () => {
    const rows = Array.from({ length: 600 }, (_, i) => mkRow({ title: `Team${i} vs Other${i}`, home: `Team${i}`, away: `Other${i}` }));
    const spies = spyWrites();
    const r = sync(rows);
    expect(r.created).toBe(600);
    expect(spies.insert).not.toHaveBeenCalled();
    const matchCalls = spies.insertMany.mock.calls.filter((c) => c[0] === 'matches');
    expect(matchCalls).toHaveLength(1);
    expect((matchCalls[0][1] as unknown[]).length).toBe(600);
    expect(db.list('matches')).toHaveLength(600);
    expect(db.list('activityLogs').filter((l) => l.entity === 'matches')).toHaveLength(1);
    expect(spies.insertMany.mock.calls.every((c) => (c[2] as { log?: boolean }).log === false)).toBe(true);
  });

  it('auto-creates a shared competition / participant only once within a run', () => {
    const before = db.list('competitions').length;
    sync([mkRow({ title: 'A vs B', home: 'Alpha', away: 'Beta' }), mkRow({ title: 'A vs C', home: 'Alpha', away: 'Gamma' })]);
    expect(db.list('competitions')).toHaveLength(before + 1);
    expect(db.list('participants').filter((p) => p.name === 'Alpha')).toHaveLength(1);
  });

  it('settings writes (lock/status) create no activity log and no-op patches are skipped', () => {
    writeSyncSettings({ lastResult: 'x' });
    const logs = db.list('activityLogs').length;
    const upd = vi.spyOn(db, 'update');
    writeSyncSettings({ lastResult: 'x' });
    expect(upd).not.toHaveBeenCalled();
    writeSyncSettings({ lastResult: 'y' });
    expect(upd).toHaveBeenCalledTimes(1);
    expect(db.list('activityLogs').length).toBe(logs);
  });

  it('mergeMatches writes a single merge log', () => {
    sync([mkRow(), mkRow({ title: 'C vs D' })]);
    const [a, b] = db.list('matches');
    const before = db.list('activityLogs').length;
    mergeMatches(a.id, b.id);
    const added = db.list('activityLogs').slice(before);
    expect(added).toHaveLength(1);
    expect(added[0].action).toBe('merge');
  });
});

describe('sameJson', () => {
  it('ignores key order and undefined/null', () => {
    expect(sameJson({ a: '1', b: '2' }, { b: '2', a: '1' })).toBe(true);
    expect(sameJson({ a: undefined }, {})).toBe(true);
    expect(sameJson(undefined, null)).toBe(true);
    expect(sameJson({ a: '1' }, { a: '2' })).toBe(false);
  });
});
