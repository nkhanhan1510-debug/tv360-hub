// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { RetentionCard } from './RetentionCard';

let mockAdmin = false;
vi.mock('@/auth', () => ({ useAuth: () => ({ isAdmin: mockAdmin, isManager: true }) }));
vi.mock('@/components/ui', async (orig) => ({ ...(await orig<object>()), useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

describe('RetentionCard', () => {
  afterEach(cleanup);
  it('non-admin cannot change months', () => {
    mockAdmin = false;
    render(<RetentionCard />);
    expect((screen.getByLabelText(/Số tháng giữ lại/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText('Lưu')).toBeNull();
  });
  it('admin can', () => {
    mockAdmin = true;
    render(<RetentionCard />);
    expect((screen.getByLabelText(/Số tháng giữ lại/) as HTMLInputElement).disabled).toBe(false);
  });
  it('shows data deleted on the next purge date', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T10:00:00+07:00'));
    mockAdmin = true;
    render(<RetentionCard />);
    vi.useRealTimers();
    expect(screen.getByText(/01\/01\/2027/)).toBeTruthy();
    expect(screen.getByText(/trước 01\/11\/2026/)).toBeTruthy();
    expect(screen.getByText('10/2026')).toBeTruthy();
  });
});
