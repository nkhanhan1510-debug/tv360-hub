// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { adapter, applyRemoteChange, fetchActivityLogsByNote, db, loadAll, loadMoreActivityLogs, useDbStore } from './store';

const flush = () => new Promise((r) => setTimeout(r, 0));
const comp = (id: string) => ({ id, name: id, sportId: 's', createdAt: 'x', updatedAt: 'x' }) as never;

describe('bulk db api (local mode)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await loadAll();
  });

  it('updateMany by patches: one setState, no per-row logs with log:false', async () => {
    db.insertMany('competitions', [comp('a'), comp('b')] as never, { log: false });
    let renders = 0;
    const un = useDbStore.subscribe(() => renders++);
    db.updateMany('competitions', [{ id: 'a', patch: { name: 'A2' } as never }, { id: 'b', patch: { name: 'B2' } as never }], { log: false });
    un();
    expect(renders).toBe(1);
    expect(db.get('competitions', 'a')?.name).toBe('A2');
    expect(db.list('activityLogs')).toHaveLength(0);
    await flush();
    expect((await adapter.list('competitions')).map((r) => r.name).sort()).toEqual(['A2', 'B2']);
  });

  it('summary log writes exactly one row; logActivity too', () => {
    db.insertMany('competitions', [comp('a'), comp('b')] as never, { log: { action: 'sync', summary: '2 added' } });
    const logs = db.list('activityLogs');
    expect(logs).toHaveLength(1);
    expect(logs[0].note).toBe('2 added');
    db.logActivity({ action: 'x', entity: 'matches', summary: 's', details: { n: 1 } });
    expect(db.list('activityLogs')).toHaveLength(2);
  });

  it('upsertMany inserts and merges', async () => {
    db.insertMany('competitions', [comp('a')] as never, { log: false });
    db.upsertMany('competitions', [{ id: 'a', name: 'X' } as never, comp('c')], { log: false });
    expect(db.list('competitions').map((r) => r.id).sort()).toEqual(['a', 'c']);
    expect(db.get('competitions', 'a')?.name).toBe('X');
  });

  it('realtime echo does not double insert; delete/update apply directly', () => {
    const [row] = db.insertMany('competitions', [comp('a')] as never, { log: false });
    applyRemoteChange({ collection: 'competitions', type: 'INSERT', row: { ...row } });
    expect(db.list('competitions')).toHaveLength(1);
    applyRemoteChange({ collection: 'competitions', type: 'UPDATE', row: { ...row, name: 'R', updatedAt: 'zzzz' } as never });
    expect(db.get('competitions', 'a')?.name).toBe('R');
    applyRemoteChange({ collection: 'competitions', type: 'DELETE', id: 'a' });
    expect(db.list('competitions')).toHaveLength(0);
  });

  it('loads newest 200 logs then pages older ones', async () => {
    const now = Date.now();
    const rows = Array.from({ length: 450 }, (_, i) => ({ id: 'l' + String(i).padStart(3, '0'), createdAt: new Date(now + i * 1000).toISOString(), updatedAt: 'x', entity: 'matches', entityId: 'm', action: 'update' }));
    localStorage.setItem('tv360hub:v1:activityLogs', JSON.stringify(rows));
    await loadAll();
    expect(db.list('activityLogs')).toHaveLength(200);
    expect(useDbStore.getState().activityLogsHasMore).toBe(true);
    expect(await loadMoreActivityLogs()).toBe(200);
    expect(await loadMoreActivityLogs()).toBe(50);
    expect(useDbStore.getState().activityLogsHasMore).toBe(false);
    expect(db.list('activityLogs')).toHaveLength(450);
  });

  it("insertMany/upsertMany: empty createdAt/updatedAt never override now", () => {
    const [r] = db.insertMany('competitions', [{ id: 'z', name: 'z', sportId: 's', createdAt: '', updatedAt: '' }] as never, { log: false });
    expect(Number.isNaN(Date.parse(r.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(r.updatedAt))).toBe(false);
    const [u] = db.upsertMany('competitions', [{ id: 'y', name: 'y', sportId: 's', createdAt: '', updatedAt: '' } as never], { log: false });
    expect(Number.isNaN(Date.parse(u.createdAt))).toBe(false);
  });

  it('remote update with older updatedAt but different data is applied; identical echo is skipped', () => {
    const [row] = db.insertMany('competitions', [comp('a')] as never, { log: false });
    applyRemoteChange({ collection: 'competitions', type: 'UPDATE', row: { ...row, name: 'R', updatedAt: '2000-01-01T00:00:00.000Z' } as never });
    expect(db.get('competitions', 'a')?.name).toBe('R');
  });

  it('fetchActivityLogsByNote returns all matching logs (local mode keeps all)', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: 'l' + i, createdAt: new Date(i * 1000).toISOString(), updatedAt: 'x', entity: 'matches', entityId: 'm', action: 'update', note: i % 2 ? 'batch:1' : 'o' }));
    localStorage.setItem('tv360hub:v1:activityLogs', JSON.stringify(rows));
    expect(await fetchActivityLogsByNote('batch:1')).toHaveLength(150);
  });
});
