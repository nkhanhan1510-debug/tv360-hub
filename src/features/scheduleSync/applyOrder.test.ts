import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { adapter, applyRemoteChange, db, useDbStore } from '@/data/store';
import { fromLocalInput } from '@/lib/time';
import { COLLECTIONS } from '@/types';
import { applyPlanAsync, planSync } from './apply';
import { makeSyncKey } from './syncKey';
import type { ParsedScheduleRow } from './types';

const row: ParsedScheduleRow = {
  sheetRow: 10, competition: 'Giải Mới Order', title: 'Alpha vs Beta', home: 'Alpha', away: 'Beta', date: '2026-03-01', time: '19:00',
  startAt: fromLocalInput('2026-03-01', '19:00'), durationMin: 120, hot: false, meta: { __sheet: 'T3' },
  syncKey: makeSyncKey('Giải Mới Order', '2026-03-01', 'Alpha vs Beta'),
};

function load() {
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
  data.matches = [];
  data.activityLogs = [];
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
}

describe('applyPlanAsync ordering', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    load();
  });

  it('inserts matches only after competitions insert resolved', async () => {
    const events: string[] = [];
    vi.spyOn(adapter, 'insert').mockImplementation(async (c) => {
      if (c === 'competitions') {
        await new Promise((r) => setTimeout(r, 30));
      }
      events.push(c);
    });
    const r = await applyPlanAsync(planSync([row]));
    expect(r.error).toBeUndefined();
    expect(r.created).toBe(1);
    expect(events.indexOf('competitions')).toBeLessThan(events.indexOf('matches'));
  });

  it('does not insert matches nor log when competitions insert fails', async () => {
    const calls: string[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(adapter, 'list').mockResolvedValue([]);
    vi.spyOn(adapter, 'insert').mockImplementation(async (c) => {
      calls.push(c);
      if (c === 'competitions') throw new Error('boom');
    });
    const r = await applyPlanAsync(planSync([row]));
    expect(r.error).toContain('boom');
    expect(r.created).toBe(0);
    expect(calls).not.toContain('matches');
    expect(db.list('activityLogs').filter((l) => l.action === 'sync')).toHaveLength(0);
  });
});

describe('realtime echo', () => {
  it('skips an echo whose keys are in a different order', () => {
    load();
    const [sport] = db.list('sports');
    const echo = Object.fromEntries(Object.entries(sport).reverse()) as { id: string };
    const before = db.list('sports');
    applyRemoteChange({ collection: 'sports', type: 'UPDATE', row: echo });
    expect(db.list('sports')).toBe(before);
  });
});
