import { describe, expect, it } from 'vitest';
import { monthToPurge, nextPurgeDate, retentionCutoff } from './retention';

describe('retention', () => {
  it('cutoff keeps current + 2 previous VN months', () => {
    expect(retentionCutoff(new Date('2026-12-01T00:00:00+07:00'))).toBe('2026-10-01');
    expect(retentionCutoff(new Date('2026-11-30T23:59:00+07:00'))).toBe('2026-09-01');
    expect(retentionCutoff(new Date('2026-01-15T10:00:00+07:00'))).toBe('2025-11-01');
    expect(retentionCutoff(new Date('2026-12-10T10:00:00+07:00'), 1)).toBe('2026-12-01');
    expect(retentionCutoff(new Date('2026-12-10T10:00:00+07:00'), 12)).toBe('2026-01-01');
  });
  it('uses VN timezone at the UTC boundary', () => {
    // 2026-11-30T17:30Z == 2026-12-01 00:30 VN
    expect(retentionCutoff(new Date('2026-11-30T17:30:00Z'))).toBe('2026-10-01');
  });
  it('nextPurgeDate is the 1st of next VN month', () => {
    expect(nextPurgeDate(new Date('2026-12-08T10:00:00+07:00'))).toBe('2027-01-01');
    expect(nextPurgeDate(new Date('2026-11-30T23:59:00+07:00'))).toBe('2026-12-01');
    expect(nextPurgeDate(new Date('2026-12-01T00:00:00+07:00'))).toBe('2027-01-01');
  });
  it('monthToPurge is the month dropped on nextPurgeDate', () => {
    expect(monthToPurge(new Date('2026-12-08T10:00:00+07:00'), 3)).toEqual({ year: 2026, month: 10 });
    expect(monthToPurge(new Date('2026-01-08T10:00:00+07:00'), 3)).toEqual({ year: 2025, month: 11 });
    expect(monthToPurge(new Date('2026-12-08T10:00:00+07:00'), 1)).toEqual({ year: 2026, month: 12 });
  });
});

describe('next purge cutoff', () => {
  it('on 2026-12-08 with 3 months deletes before 2026-11-01', () => {
    const now = new Date('2026-12-08T10:00:00+07:00');
    const purgeDay = new Date(`${nextPurgeDate(now)}T00:00:00+07:00`);
    expect(retentionCutoff(purgeDay, 3)).toBe('2026-11-01');
    expect(monthToPurge(purgeDay, 3)).toEqual({ year: 2026, month: 11 });
  });
});
