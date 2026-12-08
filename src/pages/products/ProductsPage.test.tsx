// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SystemRole } from '@/types';

let data: typeof import('@/data');

async function mount(role: SystemRole) {
  const s = data.db.list('staff').find((x) => x.systemRole === role);
  localStorage.setItem('tv360hub:v1:session', s!.id);
  const { AuthProvider } = await import('@/auth/AuthContext');
  const { ToastProvider } = await import('@/components/ui/Toast');
  const { default: ProductsPage } = await import('./ProductsPage');
  await act(async () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider>
            <ProductsPage />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
}

beforeAll(async () => {
  localStorage.clear();
  data = await import('@/data');
  await data.initData();
  const base = data.db.list('staff')[0];
  for (const role of ['manager', 'producer'] as const) {
    if (data.db.list('staff').some((x) => x.systemRole === role)) continue;
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base;
    data.db.insert('staff', { ...rest, fullName: role, displayName: role, systemRole: role, email: `${role}@x.vn` });
  }
});
afterEach(cleanup);

describe('ProductsPage permissions', () => {
  it('producer sees only "Của tôi"', async () => {
    await mount('producer');
    expect(screen.getByRole('tab', { name: /Của tôi/ })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Tổng hợp tháng/ })).toBeNull();
    expect(screen.queryByText('Xuất đối soát')).toBeNull();
  });
  it('manager sees the month tab with export', async () => {
    await mount('manager');
    const tab = screen.getByRole('tab', { name: /Tổng hợp tháng/ });
    await act(async () => tab.click());
    expect(screen.getByText('Xuất đối soát')).toBeTruthy();
  });
});
