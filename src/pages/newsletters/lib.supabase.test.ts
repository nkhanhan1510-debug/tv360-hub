import { describe, expect, it, vi } from 'vitest';

const { rpc, reload, insert, update } = vi.hoisted(() => ({
  rpc: vi.fn(() => Promise.resolve({ error: null })),
  reload: vi.fn(() => Promise.resolve()),
  insert: vi.fn(),
  update: vi.fn(),
}));
vi.mock('@/data/supabaseClient', () => ({ isSupabaseMode: true, supabase: { rpc } }));
vi.mock('@/data/store', () => ({
  db: { list: () => [], settings: () => ({ newsletter: { defaultSlots: ['07:00', '17:00'] } }), insert, update },
  reloadCollection: reload,
}));
vi.mock('@/data', () => ({ db: { list: (c: string) => (c === 'newsletters' ? [{ id: 'n1', date: '2026-05-04' }] : []), insert, update } }));

import { setTaskStaff } from './lib';

describe('setTaskStaff (supabase mode)', () => {
  it('never inserts a task row from the client; ensures the day instead', async () => {
    expect(setTaskStaff('n1', 'script', 's1')).toBe(true);
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith('ensure_newsletter_day', expect.objectContaining({ p_date: '2026-05-04' })));
    expect(insert).not.toHaveBeenCalled();
  });
});
