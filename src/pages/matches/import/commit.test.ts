import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { UNL_SAMPLE_CSV } from '@/data/unlSample';
import { formatVN } from '@/lib/time';
import { COLLECTIONS } from '@/types';
import { commitImport, undoImport } from './commit';
import { applyMapping, autoDetectMapping, parseDelimited, type ImportOptions } from './parser';

// in-memory localStorage so background persistence succeeds in node
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const opts: ImportOptions = { mode: 'create', createParticipants: true, createStages: true, createChannels: false };

function loadSeed(withMatches: boolean) {
  mem.clear();
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
  if (!withMatches) {
    data.matches = [];
    data.assignments = [];
  }
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
}

const rawUNL = () => {
  const t = parseDelimited(UNL_SAMPLE_CSV, 'unl.csv');
  return applyMapping(t, autoDetectMapping(t.headers));
};

describe('import commit / undo', () => {
  beforeEach(() => loadSeed(false));

  it('imports the UNL sample: 56 matches, 56 published main assignments, template tasks, batch recorded', () => {
    const r = commitImport({ raw: rawUNL(), skipped: new Set(), options: opts, fileName: 'unl.csv', source: 'csv', mapping: {}, generateTasks: true });
    expect(r.created).toBe(56);
    expect(r.errors).toBe(0);
    expect(db.list('matches')).toHaveLength(56);
    const as = db.list('assignments');
    expect(as).toHaveLength(56);
    expect(as.every((a) => a.status === 'published')).toBe(true);
    const main = db.list('assignmentRoles').find((x) => x.code === 'main')!;
    expect(as.every((a) => a.roleId === main.id)).toBe(true);
    // tasks feature is disabled (TASKS_ENABLED=false): generateTasks:true must not create tasks
    expect(db.list('tasks')).toHaveLength(0);
    expect(r.tasks).toBe(0);
    const first = db.list('matches').find((m) => m.title === 'Hà Lan vs Đức' && formatVN(m.startAt, 'dd/MM') === '25/09')!;
    expect(formatVN(first.startAt, 'yyyy-MM-dd HH:mm')).toBe('2026-09-25 01:45');
    expect(db.get('staff', as.find((a) => a.matchId === first.id)!.staffId)!.displayName).toBe('Tú');
    const b = db.get('importBatches', r.batch.id)!;
    expect(b.createdMatchIds).toHaveLength(56);
    expect(b.stats.created).toBe(56);
    expect(db.list('notifications').length).toBeGreaterThan(0);
  });

  it('undo removes created entities and marks revertedAt', async () => {
    const r = commitImport({ raw: rawUNL(), skipped: new Set(), options: opts, fileName: 'unl.csv', source: 'csv', mapping: {}, generateTasks: true });
    const u = await undoImport(r.batch.id);
    expect(u.removedMatches).toBe(56);
    expect(db.list('matches')).toHaveLength(0);
    expect(db.list('assignments')).toHaveLength(0);
    expect(db.list('tasks')).toHaveLength(0);
    expect(db.get('importBatches', r.batch.id)!.revertedAt).toBeTruthy();
  });

  it('update mode updates existing seeded matches and undo restores them', async () => {
    loadSeed(true);
    const raw = rawUNL();
    raw[0].time = '2:00';
    const target = db.list('matches').find((m) => m.title === 'Hà Lan vs Đức' && formatVN(m.startAt, 'dd/MM') === '25/09')!;
    const r = commitImport({ raw, skipped: new Set(), options: { ...opts, mode: 'update' }, fileName: 'unl.csv', source: 'csv', mapping: {}, generateTasks: false });
    expect(r.updated).toBe(56);
    expect(r.created).toBe(0);
    expect(formatVN(db.get('matches', target.id)!.startAt, 'HH:mm')).toBe('02:00');
    await undoImport(r.batch.id);
    expect(formatVN(db.get('matches', target.id)!.startAt, 'HH:mm')).toBe('01:45');
    expect(db.list('matches')).toHaveLength(56);
  });

  it('undo aborts with an error (no partial restore) when snapshots are missing', async () => {
    loadSeed(true);
    const raw = rawUNL();
    const r = commitImport({ raw, skipped: new Set(), options: { ...opts, mode: 'update' }, fileName: 'unl.csv', source: 'csv', mapping: {}, generateTasks: false });
    useDbStore.setState((st) => ({ data: { ...st.data, activityLogs: [] } }));
    mem.delete('tv360hub:v1:activityLogs');
    const before = db.list('matches').length;
    await expect(undoImport(r.batch.id)).rejects.toThrow(/Không thể hoàn tác/);
    expect(db.list('matches')).toHaveLength(before);
    expect(db.get('importBatches', r.batch.id)!.revertedAt).toBeFalsy();
  });

  it('skipped rows and unknown staff rows are not imported', () => {
    const raw = rawUNL();
    raw[1].staff = 'Ma';
    const r = commitImport({ raw, skipped: new Set([0]), options: opts, fileName: 'x', source: 'paste', mapping: {}, generateTasks: false });
    expect(r.created).toBe(54);
    expect(r.errors).toBe(1);
    expect(r.skipped).toBe(1);
  });

  it('import path includes newsletter shifts (merged parallel warning)', async () => {
    const raw = rawUNL();
    const T = '2026-01-01T00:00:00.000Z';
    const tu = db.list('staff').find((x) => x.displayName === 'Tú')!;
    const probe = commitImport({ raw, skipped: new Set(), options: opts, fileName: 'p', source: 'csv', mapping: {}, generateTasks: false });
    const pm = db.get('matches', db.list('assignments').find((a) => a.staffId === tu.id)!.matchId)!;
    const at = new Date(new Date(pm.startAt).getTime() + 30 * 60_000).toISOString();
    const date = formatVN(at, 'yyyy-MM-dd');
    const time = formatVN(at, 'HH:mm');
    await undoImport(probe.batch.id);
    db.updateSettings({ maxParallelMatches: 1 });
    useDbStore.setState((st) => ({ data: { ...st.data,
      newsletters: [{ id: 'nlx', date, slotIndex: 0, time, status: 'draft', createdAt: T, updatedAt: T }],
      newsletterTasks: [{ id: 'tnlx', newsletterId: 'nlx', kind: 'script', staffId: tu.id, createdAt: T, updatedAt: T }] } }) as never);
    commitImport({ raw, skipped: new Set(), options: opts, fileName: 'a', source: 'csv', mapping: {}, generateTasks: false });
    const issues = db.list('assignments').flatMap((a) => a.conflictDetails ?? []);
    const par = issues.find((i) => i.code === 'PARALLEL_EXCEEDED' && (i.details?.newsletters ?? 0) > 0);
    expect(par).toBeTruthy();
    expect(par!.level).toBe('warn');
  });
});
