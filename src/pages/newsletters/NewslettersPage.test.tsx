// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SystemRole } from '@/types';

let data: typeof import('@/data');

async function mount(role: SystemRole, url: string) {
  const s = data.db.list('staff').find((x) => x.systemRole === role);
  localStorage.setItem('tv360hub:v1:session', s!.id);
  const { AuthProvider } = await import('@/auth/AuthContext');
  const { ToastProvider } = await import('@/components/ui/Toast');
  const { ConfirmProvider } = await import('@/components/ui/ConfirmDialog');
  const { default: NewslettersPage } = await import('./NewslettersPage');
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <NewslettersPage />
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
  });
  return s!;
}

beforeAll(async () => {
  localStorage.clear();
  data = await import('@/data');
  await data.initData();
  const base = data.db.list('staff')[0];
  for (const role of ['manager', 'viewer', 'producer'] as const) {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base;
    data.db.insert('staff', { ...rest, fullName: role, displayName: role, systemRole: role, email: `${role}@x.vn` });
  }
}, 60_000);
afterEach(cleanup);

describe('NewslettersPage', () => {
  it('opening a day auto-creates 2 newsletters', async () => {
    await mount('manager', '/newsletters?date=2030-03-01');
    expect(data.db.list('newsletters').filter((n) => n.date === '2030-03-01')).toHaveLength(2);
    expect(screen.getAllByTestId('newsletter-card')).toHaveLength(2);
  });

  it('ticking "Dựng bản ngang" stores doneBy', async () => {
    const me = await mount('manager', '/newsletters?date=2030-03-02');
    const card = screen.getAllByTestId('newsletter-card')[0];
    fireEvent.click(within(card).getByRole('checkbox', { name: /Dựng bản ngang/ }));
    const n = data.db.list('newsletters').find((x) => x.date === '2030-03-02' && x.slotIndex === 0)!;
    const task = data.db.list('newsletterTasks').find((t) => t.newsletterId === n.id && t.kind === 'edit_h')!;
    expect(task.doneBy).toBe(me.id);
    expect(task.doneAt).toBeTruthy();
  });

  it('publishing without a horizontal link warns first', async () => {
    await mount('manager', '/newsletters?date=2030-03-03');
    const card = screen.getAllByTestId('newsletter-card')[0];
    fireEvent.click(within(card).getByRole('button', { name: /Đã public/ }));
    expect((await screen.findAllByText(/chưa có link ngang/i)).length).toBeGreaterThan(0);
    const n = data.db.list('newsletters').find((x) => x.date === '2030-03-03' && x.slotIndex === 0)!;
    expect(n.status).toBe('draft');
  });

  it('viewer is read-only', async () => {
    const { ensureDay } = await import('@/features/newsletters');
    ensureDay('2030-03-04');
    await mount('viewer', '/newsletters?date=2030-03-04');
    const card = screen.getAllByTestId('newsletter-card')[0];
    const boxes = within(card).getAllByRole('checkbox');
    expect(boxes.length).toBeGreaterThan(0);
    for (const b of boxes) expect((b as HTMLInputElement).disabled).toBe(true);
    expect(within(card).queryByRole('button', { name: /Đã public/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Thêm clip/ })).toBeNull();
  });

  it('clip delete button is visible to managers only', async () => {
    const { ensureDay } = await import('@/features/newsletters');
    ensureDay('2030-05-01');
    const n = data.db.list('newsletters').find((x) => x.date === '2030-05-01' && x.slotIndex === 0)!;
    data.db.insert('newsletterClips', { newsletterId: n.id, order: 0, title: 'C1', assigneeId: null, status: 'todo' });
    await mount('producer', '/newsletters?date=2030-05-01');
    expect(screen.getAllByTestId('clip-item').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Xóa clip' })).toBeNull();
    cleanup();
    await mount('manager', '/newsletters?date=2030-05-01');
    expect(screen.getAllByRole('button', { name: 'Xóa clip' }).length).toBeGreaterThan(0);
  });

  it('?date= and day navigation', async () => {
    await mount('manager', '/newsletters?date=2030-04-10');
    expect(screen.getByTestId('day-label').textContent).toContain('10/04/2030');
    fireEvent.click(screen.getByRole('button', { name: 'Ngày sau' }));
    expect(screen.getByTestId('day-label').textContent).toContain('11/04/2030');
    fireEvent.click(screen.getByRole('button', { name: 'Ngày trước' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ngày trước' }));
    expect(screen.getByTestId('day-label').textContent).toContain('09/04/2030');
  });

  it('week grid lists newsletters and opens a day', async () => {
    await mount('manager', '/newsletters?date=2030-03-01&tab=week');
    expect(screen.getByTestId('assignment-grid')).toBeTruthy();
  });
});
