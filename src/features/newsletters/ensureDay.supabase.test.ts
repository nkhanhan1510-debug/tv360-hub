import { describe, expect, it, vi } from 'vitest';

const { rpc, reload } = vi.hoisted(() => ({
  rpc: vi.fn(() => Promise.resolve({ error: null })),
  reload: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/data/supabaseClient', () => ({ isSupabaseMode: true, supabase: { rpc } }));
vi.mock('@/data/store', () => ({
  db: { list: () => [], settings: () => ({ newsletter: { defaultSlots: ['07:00', '17:00'], durationMin: 60 } }) },
  reloadCollection: reload,
}));

import { ensureDay } from './ensureDay';

describe('ensureDay (supabase mode)', () => {
  it('calls the RPC once and reloads newsletters + tasks', async () => {
    ensureDay('2026-03-02');
    ensureDay('2026-03-02');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('ensure_newsletter_day', { p_date: '2026-03-02', p_slots: ['07:00', '17:00'] });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(reload).toHaveBeenCalledWith('newsletters');
    expect(reload).toHaveBeenCalledWith('newsletterTasks');
  });
});
