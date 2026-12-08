// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn(async () => ({ data: {}, error: null }));
const state = { isSupabaseMode: false };
vi.mock('@/data/supabaseClient', () => ({
  get isSupabaseMode() {
    return state.isSupabaseMode;
  },
  supabase: { functions: { invoke } },
}));

let data: typeof import('@/data');
let fetchPreview: typeof import('./fetchPreview').fetchPreview;
const fetchSpy = vi.fn();

function mk(url: string, extra: Record<string, unknown> = {}) {
  return data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'm1', slot: 's', url, platform: 'other', ...extra });
}

describe('fetchPreview', () => {
  beforeAll(async () => {
    localStorage.clear();
    data = await import('@/data');
    await data.initData();
    ({ fetchPreview } = await import('./fetchPreview'));
    vi.stubGlobal('fetch', fetchSpy);
  }, 60_000);
  beforeEach(() => {
    invoke.mockClear();
    fetchSpy.mockClear();
    state.isSupabaseMode = false;
  });

  it('local mode: sets YouTube thumbnail with no network or invoke', async () => {
    const l = mk('https://youtu.be/dQw4w9WgXcQ');
    await fetchPreview(l);
    const after = data.db.get('contentLinks', l.id)!;
    expect(after.thumbnailUrl).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(after.thumbSource).toBe('auto');
    expect(after.fetchedAt).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('local mode: non-YouTube does nothing and makes no calls', async () => {
    const l = mk('https://www.tiktok.com/@a/video/1');
    await fetchPreview(l);
    expect(data.db.get('contentLinks', l.id)!.thumbnailUrl ?? null).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never overwrites a manual thumbnail', async () => {
    const l = mk('https://youtu.be/dQw4w9WgXcQ', { thumbnailUrl: 'https://x.test/m.png', thumbSource: 'manual' });
    await fetchPreview(l, { force: true });
    expect(data.db.get('contentLinks', l.id)!.thumbnailUrl).toBe('https://x.test/m.png');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('supabase mode: non-YouTube invokes the function with linkId', async () => {
    state.isSupabaseMode = true;
    const l = mk('https://www.tiktok.com/@a/video/1');
    await fetchPreview(l);
    expect(invoke).toHaveBeenCalledWith('link-preview', { body: { linkId: l.id } });
  });

  it('supabase mode: YouTube also goes through the function (no client-side shortcut)', async () => {
    state.isSupabaseMode = true;
    const l = mk('https://youtu.be/dQw4w9WgXcQ');
    await fetchPreview(l);
    expect(invoke).toHaveBeenCalledWith('link-preview', { body: { linkId: l.id } });
    expect(data.db.get('contentLinks', l.id)!.thumbnailUrl ?? null).toBeNull();
  });
});
