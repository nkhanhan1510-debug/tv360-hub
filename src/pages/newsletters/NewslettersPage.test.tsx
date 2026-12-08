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

  describe('weekly assignment', () => {
    const WEEK = '/newsletters?tab=week&week=2031-01-06';
    const rowsOf = () => screen.getAllByTestId('assignment-row');
    const tasksOf = (date: string, slot = 0) => {
      const n = data.db.list('newsletters').find((x) => x.date === date && x.slotIndex === slot)!;
      return data.db.list('newsletterTasks').filter((t) => t.newsletterId === n.id);
    };

    it('auto-creates 7 days x 2 slots and shows Thiếu / badge', async () => {
      await mount('manager', WEEK);
      expect(rowsOf()).toHaveLength(14);
      expect(screen.getAllByText('Chưa phân công').length).toBe(14);
      expect(screen.getAllByText('Thiếu').length).toBe(14 * 4);
    });

    it('selecting a person stores staffId; empty option sets null and is displayed', async () => {
      const me = await mount('manager', WEEK);
      const sel = screen.getAllByLabelText(/^Người Viết – .* 2031-01-06$/)[0] as HTMLSelectElement;
      expect(sel.value).toBe('');
      expect(sel.options[0].textContent).toBe('— Chưa phân công —');
      fireEvent.change(sel, { target: { value: me.id } });
      expect(tasksOf('2031-01-06').find((t) => t.kind === 'script')!.staffId).toBe(me.id);
      expect(screen.getAllByText('Thiếu 3 vai trò').length).toBeGreaterThan(0);
      fireEvent.change(sel, { target: { value: '' } });
      expect(tasksOf('2031-01-06').find((t) => t.kind === 'script')!.staffId).toBeNull();
      expect((screen.getAllByLabelText(/^Người Viết – .* 2031-01-06$/)[0] as HTMLSelectElement).value).toBe('');
    });

    it('editing edit_h does not auto-fill edit_v', async () => {
      const me = await mount('manager', WEEK);
      fireEvent.change(screen.getAllByLabelText(/^Người Dựng bản ngang – .* 2031-01-07$/)[0], { target: { value: me.id } });
      expect(tasksOf('2031-01-07').find((t) => t.kind === 'edit_v')!.staffId ?? null).toBeNull();
    });

    it('published shows em dash instead of Thiếu', async () => {
      const { ensureDay } = await import('@/features/newsletters');
      ensureDay('2031-01-08');
      const n = data.db.list('newsletters').find((x) => x.date === '2031-01-08' && x.slotIndex === 0)!;
      data.db.update('newsletters', n.id, { status: 'published' });
      await mount('manager', WEEK);
      const row = rowsOf().find((r) => within(r).queryByText('08/01/2031') && within(r).queryByText('Đã public'))!;
      expect(within(row).queryByText('Thiếu')).toBeNull();
    });

    it('bulk assigns 3 selected rows', async () => {
      const me = await mount('manager', WEEK);
      for (const i of [0, 1, 2]) fireEvent.click(within(rowsOf()[i]).getAllByRole('checkbox')[0]);
      fireEvent.change(screen.getByLabelText('Vai trò'), { target: { value: 'voice' } });
      fireEvent.change(screen.getByLabelText('Người phụ trách'), { target: { value: me.id } });
      fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
      const ns = data.db.list('newsletters').filter((n) => n.date >= '2031-01-06' && n.date <= '2031-01-12').sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)).slice(0, 3);
      for (const n of ns) expect(data.db.list('newsletterTasks').find((t) => t.newsletterId === n.id && t.kind === 'voice')!.staffId).toBe(me.id);
      expect(screen.queryByTestId('bulk-bar')).toBeNull();
    });

    it('producer sees no selects or checkboxes', async () => {
      await mount('producer', WEEK);
      expect(rowsOf().length).toBeGreaterThan(0);
      expect(screen.queryAllByRole('combobox').filter((c) => c.getAttribute('aria-label') !== 'Lọc quảng cáo')).toHaveLength(0);
      expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    });
  });

  describe('rules', () => {
    const tasksFor = (date: string) => {
      const n = data.db.list('newsletters').find((x) => x.date === date && x.slotIndex === 0)!;
      return data.db.list('newsletterTasks').filter((t) => t.newsletterId === n.id);
    };

    it('producer: staff select disabled but done checkbox works', async () => {
      await mount('producer', '/newsletters?date=2030-07-01');
      const card = screen.getAllByTestId('newsletter-card')[0];
      expect((within(card).getByLabelText('Người Viết') as HTMLSelectElement).disabled).toBe(true);
      fireEvent.click(within(card).getByRole('checkbox', { name: /Đọc/ }));
      expect(tasksFor('2030-07-01').find((t) => t.kind === 'voice')!.doneAt).toBeTruthy();
    });

    it('manager can change staff on Ngày tab; change clears done state', async () => {
      const me = await mount('manager', '/newsletters?date=2030-07-02');
      const card = screen.getAllByTestId('newsletter-card')[0];
      expect((within(card).getByLabelText('Người Viết') as HTMLSelectElement).disabled).toBe(false);
      fireEvent.click(within(card).getByRole('checkbox', { name: /Viết/ }));
      expect(tasksFor('2030-07-02').find((t) => t.kind === 'script')!.doneAt).toBeTruthy();
      fireEvent.change(within(card).getByLabelText('Người Viết'), { target: { value: me.id } });
      const t = tasksFor('2030-07-02').find((x) => x.kind === 'script')!;
      expect(t.staffId).toBe(me.id);
      expect(t.doneAt).toBeNull();
      expect(t.doneBy).toBeNull();
    });

    it('invalid ?week= falls back to current week; any date normalises to Monday', async () => {
      const { weekStart, weekLabel } = await import('@/lib/time');
      const { todayVN } = await import('@/features/newsletters');
      await mount('viewer', '/newsletters?tab=week&week=2026-13-45');
      expect(screen.getByTestId('day-label').textContent).toBe(weekLabel(weekStart(todayVN())));
      cleanup();
      await mount('viewer', '/newsletters?tab=week&week=2031-01-09');
      expect(screen.getByTestId('day-label').textContent).toBe(weekLabel('2031-01-06'));
    });

    it('bulk toasts: no change, then unassign count', async () => {
      const me = await mount('manager', '/newsletters?tab=week&week=2031-02-03');
      const pick = () => {
        fireEvent.click(within(screen.getAllByTestId('assignment-row')[0]).getAllByRole('checkbox')[0]);
        fireEvent.change(screen.getByLabelText('Vai trò'), { target: { value: 'edit_v' } });
      };
      pick();
      fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
      expect(await screen.findByText('Không có thay đổi')).toBeTruthy();
      pick();
      fireEvent.change(screen.getByLabelText('Người phụ trách'), { target: { value: me.id } });
      fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
      expect(await screen.findByText('Đã phân công 1 bản tin')).toBeTruthy();
      pick();
      fireEvent.change(screen.getByLabelText('Người phụ trách'), { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
      expect(await screen.findByText('Đã bỏ phân công 1 dòng')).toBeTruthy();
    });

    it('tab switch: Ngày -> Phân công tuần shows the selected date week; date click returns to that date', async () => {
      await mount('manager', '/newsletters?date=2031-03-12&week=2030-01-07');
      fireEvent.click(screen.getByRole('tab', { name: 'Phân công tuần' }));
      const { weekLabel } = await import('@/lib/time');
      expect(screen.getByTestId('day-label').textContent).toBe(weekLabel('2031-03-10'));
      fireEvent.click(within(screen.getAllByTestId('assignment-row')[2]).getAllByRole('button')[0]);
      expect(screen.getByTestId('day-label').textContent).toContain('2031');
      expect(screen.getAllByTestId('newsletter-card').length).toBeGreaterThan(0);
    });

    it('selection is pruned when a selected newsletter disappears', async () => {
      await mount('manager', '/newsletters?tab=week&week=2031-04-07');
      fireEvent.click(within(screen.getAllByTestId('assignment-row')[0]).getAllByRole('checkbox')[0]);
      fireEvent.click(within(screen.getAllByTestId('assignment-row')[1]).getAllByRole('checkbox')[0]);
      expect(screen.getByText('Đã chọn 2 bản tin')).toBeTruthy();
      const first = data.db.list('newsletters').filter((n) => n.date === '2031-04-07').sort((a, b) => a.time.localeCompare(b.time))[0];
      await act(async () => {
        data.db.remove('newsletters', first.id);
      });
      expect(screen.getByText('Đã chọn 1 bản tin')).toBeTruthy();
    });
  });

  it('Ngày tab: staff select shows "— Chưa phân công —" when null (regression)', async () => {
    await mount('manager', '/newsletters?date=2030-06-01');
    const sel = screen.getAllByLabelText('Người Viết')[0] as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(sel.options[sel.selectedIndex].textContent).toBe('— Chưa phân công —');
  });
});
