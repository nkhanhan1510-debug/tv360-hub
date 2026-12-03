import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { COLLECTIONS } from '@/types';
import { generateTasksForNewMatch } from './ops';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

describe('generateTasksForNewMatch (TASKS_ENABLED = false)', () => {
  beforeEach(() => {
    mem.clear();
    const s = buildSeed();
    const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
    useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
  });

  it('creates 0 tasks when the flag is off', () => {
    const match = db.list('matches')[0];
    const typeIds = db.list('taskTypes').map((t) => t.id);
    const before = db.list('tasks').length;
    expect(typeIds.length).toBeGreaterThan(0);
    expect(generateTasksForNewMatch(match, typeIds, null)).toEqual([]);
    expect(db.list('tasks')).toHaveLength(before);
  });
});
