// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

let data: typeof import('@/data');

async function mount(ownerId: string) {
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
            <LinksPanel ownerType="match" ownerId={ownerId} slots={[{ slot: 's1', label: 'Slot 1' }]} />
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
});
