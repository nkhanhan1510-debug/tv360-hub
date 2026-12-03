// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SystemRole } from '@/types';

let data: typeof import('@/data');
let matchId: string;

async function mount(role: SystemRole) {
  const s = data.db.list('staff').find((x) => x.systemRole === role);
  localStorage.setItem('tv360hub:v1:session', s!.id);
  const { AuthProvider } = await import('@/auth/AuthContext');
  const { ToastProvider } = await import('@/components/ui/Toast');
  const { ConfirmProvider } = await import('@/components/ui/ConfirmDialog');
  const { MatchDetailDrawer } = await import('./MatchDetailDrawer');
  await act(async () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <MatchDetailDrawer matchId={matchId} onClose={() => {}} />
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
}

beforeAll(async () => {
  localStorage.clear();
  data = await import('@/data');
  await data.initData();
  matchId = data.db.list('matches')[0].id;
  const base = data.db.list('staff')[0];
  for (const role of ['manager', 'viewer'] as const) {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base;
    data.db.insert('staff', { ...rest, fullName: role, displayName: role, systemRole: role, email: `${role}@x.vn` });
  }
  data.db.update('matches', matchId, { publishedAt: null, priorityOverride: null, sheetHot: false });
}, 60_000);
afterEach(cleanup);

const change = (el: HTMLElement, v: string) => {
  fireEvent.change(el, { target: { value: v } });
  fireEvent.blur(el);
};

describe('MatchDetailDrawer highlights', () => {
  it('saving hl_youtube link makes status published', async () => {
    await mount('producer');
    expect(screen.getByTestId('hl-status').textContent).not.toBe('Đã public');
    await act(async () => change(screen.getByLabelText('Highlight YouTube'), 'https://youtu.be/abc'));
    expect(screen.getByTestId('hl-status').textContent).toBe('Đã public');
    expect(screen.getByText('1/8 link')).toBeTruthy();
  });

  it('rejects http and invalid URLs', async () => {
    await mount('producer');
    const before = data.db.list('contentLinks').length;
    await act(async () => change(screen.getByLabelText('Highlight Facebook'), 'http://facebook.com/x'));
    expect(screen.getByRole('alert')).toBeTruthy();
    await act(async () => change(screen.getByLabelText('Highlight Facebook'), 'not a url'));
    expect(data.db.list('contentLinks').length).toBe(before);
  });

  it('warns on platform mismatch', async () => {
    await mount('producer');
    await act(async () => change(screen.getByLabelText('Key moment TikTok'), 'https://youtube.com/watch?v=1'));
    expect(screen.getByRole('status').textContent).toMatch(/cần TikTok/);
  });

  it('viewer is read-only', async () => {
    await mount('viewer');
    expect((screen.getByLabelText('Highlight YouTube') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByText('Bật HOT')).toBeNull();
  });

  it('manager override toggle sets priorityOverride', async () => {
    await mount('manager');
    const sel = screen.getByLabelText('HOT');
    await act(async () => fireEvent.change(sel, { target: { value: 'big' } }));
    expect(data.db.get('matches', matchId)!.priorityOverride).toBe('big');
    await act(async () => fireEvent.change(sel, { target: { value: 'normal' } }));
    expect(data.db.get('matches', matchId)!.priorityOverride).toBe('normal');
    await act(async () => fireEvent.change(sel, { target: { value: 'auto' } }));
    expect(data.db.get('matches', matchId)!.priorityOverride).toBeNull();
  });
});
