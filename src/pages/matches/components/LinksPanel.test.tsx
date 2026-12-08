// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

let data: typeof import('@/data');

async function mount(ownerId: string, slots: { slot: string; label: string; multi?: boolean }[] = [{ slot: 's1', label: 'Slot 1' }]) {
  const s = data.db.list('staff').find((x) => x.systemRole === 'manager');
  localStorage.setItem('tv360hub:v1:session', s!.id);
  const { AuthProvider } = await import('@/auth/AuthContext');
  const { ToastProvider } = await import('@/components/ui/Toast');
  const { LinksPanel } = await import('./LinksPanel');
  await act(async () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider>
            <LinksPanel ownerType="match" ownerId={ownerId} slots={slots} />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
}

describe('LinksPanel stored URL safety', () => {
  beforeAll(async () => {
    localStorage.clear();
    data = await import('@/data');
    await data.initData();
    const base = data.db.list('staff')[0];
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base;
    data.db.insert('staff', { ...rest, fullName: 'manager', displayName: 'manager', systemRole: 'manager', email: 'manager@x.vn' });
  }, 60_000);
  afterEach(cleanup);

  it('renders no anchor for a javascript: URL in store, shows warning', async () => {
    data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'xss-1', slot: 's1', url: 'javascript:alert(1)', platform: 'other' });
    await mount('xss-1');
    expect(document.querySelector('a[href]')).toBeNull();
    expect(screen.getByText('Link không hợp lệ')).toBeTruthy();
  });

  it('renders anchor for an https URL', async () => {
    data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'ok-1', slot: 's1', url: 'https://example.com/x', platform: 'other' });
    await mount('ok-1');
    expect(document.querySelector('a[href="https://example.com/x"]')).not.toBeNull();
  });

  const KM = [{ slot: 'km_youtube', label: 'KM YT', multi: true }];

  it('multi slot: adds draft row, counter grows, URL persists with seq 2', async () => {
    data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'km-1', slot: 'km_youtube', seq: 1, url: 'https://example.com/a', platform: 'other' });
    await mount('km-1', KM);
    expect(screen.getByText('1/1 link')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText('Thêm key moment')); });
    expect(screen.getByText('1/2 link')).toBeTruthy();
    const input = screen.getByLabelText('KM YT 2');
    await act(async () => {
      fireEvent.change(input, { target: { value: 'https://example.com/b' } });
      fireEvent.blur(input);
    });
    const rows = data.db.list('contentLinks').filter((l) => l.ownerId === 'km-1');
    expect(rows.map((r) => r.seq).sort()).toEqual([1, 2]);
    expect(rows.find((r) => r.seq === 2)!.ownerStaffId).toBeTruthy();
    expect(screen.getByText('2/2 link')).toBeTruthy();
  });

  it('deleting an extra row removes the link', async () => {
    data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'km-2', slot: 'km_youtube', seq: 1, url: 'https://example.com/a', platform: 'other' });
    data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'km-2', slot: 'km_youtube', seq: 2, url: 'https://example.com/b', platform: 'other' });
    await mount('km-2', KM);
    await act(async () => { fireEvent.click(screen.getByLabelText('Xoá KM YT 2')); });
    expect(data.db.list('contentLinks').filter((l) => l.ownerId === 'km-2').length).toBe(1);
  });

  it('editing a field removes it from autoFields; shows auto label and missing dot', async () => {
    const l = data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'pf-1', slot: 's1', url: 'https://example.com/a', platform: 'other', title: 'Auto', autoFields: ['title'] });
    await mount('pf-1');
    expect(screen.getAllByText('tự động').length).toBe(1);
    expect(screen.getByTestId('missing-dot')).toBeTruthy();
    const t = screen.getByLabelText('Tiêu đề');
    await act(async () => { fireEvent.change(t, { target: { value: 'Mine' } }); fireEvent.blur(t); });
    const after = data.db.get('contentLinks', l.id)!;
    expect(after.title).toBe('Mine');
    expect(after.autoFields).not.toContain('title');
  });

  it('facebook link without thumbnail shows manual upload hint', async () => {
    data.db.insert('contentLinks', { ownerType: 'match', ownerId: 'fb-1', slot: 's1', url: 'https://www.facebook.com/x/videos/1', platform: 'facebook' });
    await mount('fb-1');
    expect(screen.getByText(/Facebook không cho lấy ảnh tự động/)).toBeTruthy();
  });
});
