// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SystemRole } from '@/types';

let data: typeof import('@/data');
let typeA: string;
let typeB: string;

async function mount(role: SystemRole, url = '/posters') {
  const s = data.db.list('staff').find((x) => x.systemRole === role);
  localStorage.setItem('tv360hub:v1:session', s!.id);
  const { AuthProvider } = await import('@/auth/AuthContext');
  const { ToastProvider } = await import('@/components/ui/Toast');
  const { ConfirmProvider } = await import('@/components/ui/ConfirmDialog');
  const { default: PostersPage } = await import('./PostersPage');
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <PostersPage />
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
  const base = data.db.list('staff')[0];
  for (const role of ['manager', 'viewer'] as const) {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base;
    data.db.insert('staff', { ...rest, fullName: role, displayName: role, systemRole: role, email: `${role}@x.vn` });
  }
  [typeA, typeB] = data.db.list('posterTypes').map((t) => t.id);
  data.db.insert('posters', { typeId: typeA, title: 'Poster Alpha', publishDate: '2026-11-01' });
  data.db.insert('posters', { typeId: typeB, title: 'Poster Beta', publishDate: '2026-11-02' });
  const m = data.db.list('matches')[0];
  data.db.insert('contentLinks', { ownerType: 'match', ownerId: m.id, slot: 'poster_result', url: 'https://example.com/result', platform: 'other' });
}, 60_000);
afterEach(cleanup);

describe('PostersPage', () => {
  it('toggles between gallery and table', async () => {
    await mount('manager');
    expect(screen.getByTestId('poster-gallery')).toBeTruthy();
    expect(screen.queryByTestId('poster-table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bảng' }));
    expect(screen.getByTestId('poster-table')).toBeTruthy();
    expect(screen.queryByTestId('poster-gallery')).toBeNull();
  });

  it('honours ?view=table and ?type= filter', async () => {
    await mount('manager', `/posters?view=table&type=${typeA}`);
    expect(screen.getByTestId('poster-table')).toBeTruthy();
    expect(screen.getByText('Poster Alpha')).toBeTruthy();
    expect(screen.queryByText('Poster Beta')).toBeNull();
  });

  it('viewer is read-only', async () => {
    await mount('viewer');
    expect(screen.getByText('Poster Alpha')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Thêm poster/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Sửa/ })).toBeNull();
  });

  it('non-viewer sees create button', async () => {
    await mount('manager');
    expect(screen.getByRole('button', { name: /Thêm poster/ })).toBeTruthy();
  });

  it('result posters section is shown and not editable', async () => {
    await mount('manager');
    const section = screen.getByTestId('result-posters');
    expect(section.textContent).toContain('Poster kết quả (từ trận)');
    expect(section.querySelector('a[href="https://example.com/result"]')).not.toBeNull();
    expect(section.querySelector('button')).toBeNull();
    expect(section.querySelector('input')).toBeNull();
  });

  it('?id= opens that poster form', async () => {
    const beta = data.db.list('posters').find((x) => x.title === 'Poster Beta')!;
    await mount('manager', `/posters?id=${beta.id}`);
    expect((screen.getByDisplayValue('Poster Beta') as HTMLInputElement).value).toBe('Poster Beta');
  });
});
