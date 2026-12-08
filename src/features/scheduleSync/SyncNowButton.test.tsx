// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
let mockManager = true;
vi.mock('@/auth', () => ({ useAuth: () => ({ isManager: mockManager }) }));
import { SyncNowButton } from './SyncNowButton';
import { useSyncStatus } from './runSync';

afterEach(() => {
  cleanup();
  mockManager = true;
  vi.unstubAllEnvs();
});

describe('SyncNowButton', () => {
  it('renders nothing without sheet id', () => {
    vi.stubEnv('VITE_SCHEDULE_SHEET_ID', '');
    const { container } = render(<SyncNowButton />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing for non-manager roles', () => {
    vi.stubEnv('VITE_SCHEDULE_SHEET_ID', 'abc');
    mockManager = false;
    const { container } = render(<SyncNowButton />);
    expect(container.firstChild).toBeNull();
  });

  it('shows counts, error, inferred and skipped details', () => {
    vi.stubEnv('VITE_SCHEDULE_SHEET_ID', 'abc');
    useSyncStatus.setState({
      running: false,
      lastRunAt: '2026-03-01T10:00:00.000Z',
      result: { created: 3, updated: 2, missing: 1, restored: 4 },
      error: 'HTTP 500',
      inferredCount: 5,
      skipped: [{ sheet: 'THÁNG 3', sheetRow: 9, reason: 'Thiếu giờ', raw: ['1', 'X'] }],
    });
    render(<SyncNowButton />);
    expect(screen.getByText(/3 mới · 2 cập nhật · 1 mất · 4 khôi phục/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('HTTP 500');
    expect(screen.getByText('5 trận suy ngày')).toBeTruthy();
    fireEvent.click(screen.getByText('1 dòng không đọc được'));
    expect(screen.getByRole('dialog').textContent).toContain('Thiếu giờ');
    expect(screen.getByRole('dialog').textContent).toContain('THÁNG 3');
  });
});

describe('SyncNowButton preview skippedOld', () => {
  it('shows skipped-old note only when N>0', () => {
    vi.stubEnv('VITE_SCHEDULE_SHEET_ID', 'abc');
    const base = { created: 1, updated: 0, missing: 0, restored: 0, hot: 0, newCompetitions: [] };
    useSyncStatus.setState({ preview: { ...base, skippedOld: 4, cutoff: '2026-01-01' }, result: null, error: null, skipped: [], inferredCount: 0 });
    const { unmount } = render(<SyncNowButton />);
    expect(screen.getByLabelText('Xem trước').textContent).toContain('Bỏ qua 4 trận cũ hơn 01/01/2026 (đã hết hạn lưu trữ)');
    unmount();
    useSyncStatus.setState({ preview: { ...base, skippedOld: 0, cutoff: '2026-01-01' } });
    render(<SyncNowButton />);
    expect(screen.getByLabelText('Xem trước').textContent).not.toContain('Bỏ qua');
  });
});
