import { beforeEach, describe, expect, it } from 'vitest';
import { clearLocalStorage } from '@/data/localAdapter';
import { db, loadAll } from '@/data/store';
import { addTaskStaff, assignedCount, extraTasks, primaryTask, removeExtraTask, setTaskStaff, tasksOfKind } from './lib';

const tasksOf = (id: string) => db.list('newsletterTasks').filter((t) => t.newsletterId === id);

describe('newsletter roles with up to 3 people', () => {
  beforeEach(async () => {
    clearLocalStorage();
    await loadAll();
    db.insert('newsletterTasks', { newsletterId: 'n1', kind: 'script', staffId: null, doneAt: null, doneBy: null }, { log: false });
  });

  it('primary row has no seq (legacy) or seq 0; extras get seq 1 and 2; max 3 people', () => {
    setTaskStaff('n1', 'script', 's1', primaryTask(tasksOf('n1'), 'script'));
    expect(primaryTask(tasksOf('n1'), 'script')?.staffId).toBe('s1');
    expect(addTaskStaff('n1', 'script', 's1', tasksOf('n1'))).toBe(false); // already in the role
    expect(addTaskStaff('n1', 'script', 's2', tasksOf('n1'))).toBe(true);
    expect(addTaskStaff('n1', 'script', 's3', tasksOf('n1'))).toBe(true);
    expect(addTaskStaff('n1', 'script', 's4', tasksOf('n1'))).toBe(false); // full
    expect(tasksOfKind(tasksOf('n1'), 'script').map((t) => [t.seq ?? 0, t.staffId])).toEqual([
      [0, 's1'],
      [1, 's2'],
      [2, 's3'],
    ]);
    expect(assignedCount(tasksOf('n1'))).toBe(1);
  });

  it('removing an extra frees its seq; the primary row is never deleted', () => {
    setTaskStaff('n1', 'script', 's1', primaryTask(tasksOf('n1'), 'script'));
    addTaskStaff('n1', 'script', 's2', tasksOf('n1'));
    addTaskStaff('n1', 'script', 's3', tasksOf('n1'));
    const [first] = extraTasks(tasksOf('n1'), 'script');
    expect(removeExtraTask(first)).toBe(true);
    expect(removeExtraTask(primaryTask(tasksOf('n1'), 'script')!)).toBe(false);
    expect(extraTasks(tasksOf('n1'), 'script').map((t) => t.staffId)).toEqual(['s3']);
    addTaskStaff('n1', 'script', 's4', tasksOf('n1'));
    expect(extraTasks(tasksOf('n1'), 'script').map((t) => [t.seq, t.staffId])).toEqual([
      [1, 's4'],
      [2, 's3'],
    ]);
  });
});

describe('setRoleStaff (checkbox picker)', () => {
  beforeEach(async () => {
    clearLocalStorage();
    await loadAll();
    db.insert('newsletterTasks', { newsletterId: 'n1', kind: 'voice', staffId: null, doneAt: null, doneBy: null }, { log: false });
  });

  it('ticks fill primary then extras; unticking primary promotes the next person', async () => {
    const { setRoleStaff } = await import('./lib');
    setRoleStaff('n1', 'voice', 'kien', true, tasksOf('n1'));
    setRoleStaff('n1', 'voice', 'quan', true, tasksOf('n1'));
    setRoleStaff('n1', 'voice', 'hanh', true, tasksOf('n1'));
    expect(setRoleStaff('n1', 'voice', 'other', true, tasksOf('n1'))).toBe(false);
    expect(tasksOfKind(tasksOf('n1'), 'voice').map((t) => t.staffId)).toEqual(['kien', 'quan', 'hanh']);
    setRoleStaff('n1', 'voice', 'kien', false, tasksOf('n1'));
    expect(primaryTask(tasksOf('n1'), 'voice')?.staffId).toBe('quan');
    expect(extraTasks(tasksOf('n1'), 'voice').map((t) => t.staffId)).toEqual(['hanh']);
    setRoleStaff('n1', 'voice', 'quan', false, tasksOf('n1'));
    setRoleStaff('n1', 'voice', 'hanh', false, tasksOf('n1'));
    expect(tasksOf('n1')).toHaveLength(1);
    expect(primaryTask(tasksOf('n1'), 'voice')?.staffId).toBeNull();
  });
});
