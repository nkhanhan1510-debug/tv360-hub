// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

let data: typeof import('@/data');

async function mount(linkId: string) {
  const s = data.db.list('staff').find((x) => x.systemRole === 'manager');
  localStorage.setItem('tv360hub:v1:session', s!.id);
  const { AuthProvider } = await import('@/auth/AuthContext');
  const { ProductFields } = await import('./ProductFields');
  const link = data.db.list('contentLinks').find((l) => l.id === linkId)!;
  let r!: ReturnType<typeof render>;
  await act(async () => {
    r = render(<AuthProvider><ProductFields link={link} canEdit /></AuthProvider>);
  });
  return r;
}

describe('ProductFields', () => {
  beforeAll(async () => {
    localStorage.clear();
    data = await import('@/data');
    await data.initData();
    const base = data.db.list('staff')[0];
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base;
    data.db.insert('staff', { ...rest, fullName: 'manager', displayName: 'manager', systemRole: 'manager', email: 'manager@x.vn' });
  }, 60_000);
  afterEach(cleanup);

  it('flushes an unsaved title on unmount', async () => {
    const l = data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'pf-1', slot: 's1', url: 'https://example.com/a', platform: 'other' });
    const spy = vi.spyOn(data.db, 'update');
    const r = await mount(l.id);
    fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Mới' } });
    r.unmount();
    expect(spy).toHaveBeenCalledWith('contentLinks', l.id, expect.objectContaining({ title: 'Mới' }));
  });

  it('shows empty date when publishedAt is null and saves only on blur', async () => {
    const l = data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'pf-2', slot: 's1', url: 'https://example.com/b', platform: 'other' });
    await mount(l.id);
    const input = screen.getByLabelText('Ngày public') as HTMLInputElement;
    expect(input.value).toBe('');
    const spy = vi.spyOn(data.db, 'update');
    spy.mockClear();
    fireEvent.change(input, { target: { value: '2026-12-01' } });
    expect(spy).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(spy).toHaveBeenCalledWith('contentLinks', l.id, expect.objectContaining({ publishedAt: '2026-12-01' }));
  });
});
