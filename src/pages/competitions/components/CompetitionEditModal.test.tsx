// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSeed } from '@/data/seed';
import { useDbStore } from '@/data/store';
import { ToastProvider } from '@/components/ui';
import { COLLECTIONS } from '@/types';
import { CompetitionEditModal } from './CompetitionEditModal';

afterEach(cleanup);

function setup() {
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
  render(
    <ToastProvider>
      <CompetitionEditModal competition={(data.competitions as never[])[0]} onClose={() => {}} onSaved={() => {}} />
    </ToastProvider>,
  );
}

describe('CompetitionEditModal validation', () => {
  it('info error (shortName > 12) shows field error and toast', () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText('UNL, UCL, F1…'), { target: { value: 'ABCDEFGHIJKLMNOP' } });
    fireEvent.click(screen.getByText('Lưu thay đổi'));
    expect(screen.getByText(/Tối đa 12 ký tự/)).toBeTruthy();
    expect(screen.getByText(/Vui lòng kiểm tra lại: Tên ngắn/)).toBeTruthy();
  });

  it('identity error while on another tab switches to identity tab with toast', () => {
    setup();
    fireEvent.click(screen.getByText('Nhận diện & mặc định'));
    const color = screen.getAllByRole('textbox').find((i) => (i as HTMLInputElement).value.startsWith('#')) as HTMLInputElement;
    fireEvent.change(color, { target: { value: 'zzz' } });
    fireEvent.click(screen.getByText('Thông tin'));
    fireEvent.click(screen.getByText('Lưu thay đổi'));
    expect(screen.getByText(/Mã màu dạng #RRGGBB/)).toBeTruthy();
    expect(screen.getByText(/Vui lòng kiểm tra lại/)).toBeTruthy();
  });
});
