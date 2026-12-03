// @vitest-environment jsdom
/**
 * Render smoke test: every route renders for a logged-in admin (local mode, seed data) without throwing.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// jsdom gaps used by recharts / layout code
beforeAll(() => {
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  Element.prototype.scrollIntoView ??= vi.fn();
});
afterEach(cleanup);

const ROUTES: [string, RegExp][] = [
  ['/', /Tổng quan/],
  ['/my?date=2026-09-25', /Lịch của tôi/],
  ['/matches', /Lịch thi đấu/],
  ['/matches?filter=overridden', /Lịch thi đấu/],
  ['/matches/import', /Import lịch/],
  ['/board', /Bảng phân công/],
  ['/busy?tab=manager', /Lịch bận/],
  ['/competitions', /Giải đấu/],
  ['/reports', /Báo cáo/],
  ['/notifications', /Thông báo/],
  ['/activity', /Lịch sử hoạt động/],
  ['/admin/catalog', /Quản trị danh mục/],
  ['/admin/staff', /Thành viên/],
  ['/settings?tab=data', /Cài đặt/],
];

describe('route render smoke (admin, local mode)', () => {
  let Wrapper: (p: { url: string }) => JSX.Element;

  beforeAll(async () => {
    localStorage.clear();
    const data = await import('@/data');
    await data.initData();
    const admin = data.db.list('staff').find((s) => s.systemRole === 'admin');
    expect(admin).toBeTruthy();
    localStorage.setItem('tv360hub:v1:session', admin!.id);
    const { AppRoutes } = await import('@/App');
    const { AuthProvider } = await import('@/auth/AuthContext');
    const { ToastProvider } = await import('@/components/ui/Toast');
    const { ConfirmProvider } = await import('@/components/ui/ConfirmDialog');
    Wrapper = ({ url }) => (
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <Suspense fallback={<div>loading</div>}>
                <AppRoutes />
              </Suspense>
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>
    );
  }, 60_000);

  it.each(ROUTES)('%s renders', async (url, heading) => {
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a));
    await act(async () => {
      render(<Wrapper url={url} />);
    });
    const h = await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 15_000 });
    expect(h).toBeTruthy();
    spy.mockRestore();
    // React logs render errors (incl. caught by boundaries) via console.error
    const real = errors.filter((e) => !String((e as unknown[])[0]).includes('not wrapped in act'));
    expect(real.map((e) => String((e as unknown[])[0]).slice(0, 300))).toEqual([]);
  }, 30_000);

  it('competition detail renders', async () => {
    const { db } = await import('@/data');
    const c = db.list('competitions')[0];
    await act(async () => {
      render(<Wrapper url={`/competitions/${c.id}`} />);
    });
    expect(await screen.findByRole('heading', { level: 1, name: c.name }, { timeout: 15_000 })).toBeTruthy();
  }, 30_000);
});
