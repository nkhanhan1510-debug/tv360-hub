// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SystemRole } from '@/types';
import { roleCan } from '@/auth/permissions';

let data: typeof import('@/data');

async function mount(role: SystemRole) {
  const s = data.db.list('staff').find((x) => x.systemRole === role);
  localStorage.setItem('tv360hub:v1:session', s!.id);
  const { AuthProvider } = await import('@/auth/AuthContext');
  const { ToastProvider } = await import('@/components/ui/Toast');
  const { ConfirmProvider } = await import('@/components/ui/ConfirmDialog');
  const { default: CatalogPage } = await import('./CatalogPage');
  await act(async () => {
    render(<MemoryRouter><ToastProvider><ConfirmProvider><AuthProvider><CatalogPage /></AuthProvider></ConfirmProvider></ToastProvider></MemoryRouter>);
  });
}

describe('CatalogPage tabs', () => {
  beforeAll(async () => {
    localStorage.clear();
    data = await import('@/data');
    await data.initData();
    const base = data.db.list('staff')[0];
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base;
    data.db.insert('staff', { ...rest, fullName: 'manager', displayName: 'manager', systemRole: 'manager', email: 'manager@x.vn' });
  }, 60_000);
  afterEach(cleanup);

  it('manager sees only the ad brands tab', async () => {
    await mount('manager');
    expect(screen.getAllByRole('tab').length).toBe(1);
    expect(screen.getByText('Nhãn hàng quảng cáo')).toBeTruthy();
    expect(screen.queryByText('Môn thể thao')).toBeNull();
  });
  it('admin sees all tabs', async () => {
    await mount('admin');
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(5);
  });
  it('producer lacks permission', () => {
    expect(roleCan('producer', 'manageAdBrands')).toBe(false);
    expect(roleCan('manager', 'manageAdBrands')).toBe(true);
    expect(roleCan('manager', 'manageCatalog')).toBe(false);
  });
});
