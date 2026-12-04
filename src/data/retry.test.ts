import { describe, expect, it, vi } from 'vitest';
import { isRetryable, withRetry } from './retry';

describe('withRetry', () => {
  it('retries network errors then succeeds', async () => {
    const fn = vi.fn().mockResolvedValueOnce({ error: { message: 'TypeError: Failed to fetch' } }).mockResolvedValueOnce({ error: null, data: 1 });
    const r = await withRetry(fn, [1, 1]);
    expect(r.error).toBeNull();
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('retries 5xx up to 3 attempts total', async () => {
    const fn = vi.fn().mockResolvedValue({ error: { message: 'x' }, status: 504 });
    const r = await withRetry(fn, [1, 1]);
    expect(r.error).toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(3);
  });
  it('does not retry 4xx or RLS errors', async () => {
    const fn = vi.fn().mockResolvedValue({ error: { message: 'rls', code: '42501' }, status: 403 });
    await withRetry(fn, [1, 1]);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(isRetryable({ message: 'x' }, 429)).toBe(true);
    expect(isRetryable({ message: 'x' }, 408)).toBe(true);
    expect(isRetryable({ message: 'x' }, 400)).toBe(false);
  });
  it('retries thrown TypeError and rethrows after last attempt', async () => {
    const fn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(withRetry(fn, [1, 1])).rejects.toThrow('Failed to fetch');
    expect(fn).toHaveBeenCalledTimes(3);
  });
  it('treats 23505 on a retry attempt as success for inserts, but not on the first attempt', async () => {
    const dup = { error: { message: 'duplicate key', code: '23505' }, status: 409 };
    const retried = vi.fn().mockResolvedValueOnce({ error: { message: 'Failed to fetch' } }).mockResolvedValueOnce(dup);
    const r = await withRetry(retried, [1, 1], { duplicateIsSuccess: true });
    expect(r.error).toBeNull();
    const first = vi.fn().mockResolvedValue(dup);
    const r2 = await withRetry(first, [1, 1], { duplicateIsSuccess: true });
    expect(r2.error).toBeTruthy();
    expect(first).toHaveBeenCalledTimes(1);
  });
});
