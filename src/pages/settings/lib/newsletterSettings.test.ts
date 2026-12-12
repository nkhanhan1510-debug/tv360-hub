import { describe, expect, it } from 'vitest';
import { isValidSlot, normalizeSlots, validateNewsletterSettings } from './newsletterSettings';

describe('isValidSlot', () => {
  it.each(['00:00', '07:05', '23:59'])('accepts %s', (s) => expect(isValidSlot(s)).toBe(true));
  it.each(['7:5', '25:00', '12:60', '', 'ab:cd', '12:5', '1200'])('rejects %s', (s) => expect(isValidSlot(s)).toBe(false));
});

describe('normalizeSlots', () => {
  it('sorts ascending without mutating input', () => {
    const input = ['18:00', '07:00'];
    expect(normalizeSlots(input)).toEqual(['07:00', '18:00']);
    expect(input).toEqual(['18:00', '07:00']);
  });
});

describe('validateNewsletterSettings', () => {
  const ok = { defaultSlots: ['07:00', '18:00'], durationMin: 60, shiftMinutes: 60, coreStaffIds: [] as string[] };
  it.each([14, 241, NaN, 30.5])('rejects shift %s', (d) => expect(validateNewsletterSettings({ ...ok, shiftMinutes: d }).shiftMinutes).toBeTruthy());
  it.each([15, 60, 240])('accepts shift %s', (d) => expect(validateNewsletterSettings({ ...ok, shiftMinutes: d })).toEqual({}));
  it('accepts valid', () => expect(validateNewsletterSettings(ok)).toEqual({}));
  it('rejects bad format', () => expect(validateNewsletterSettings({ ...ok, defaultSlots: ['7:5'] }).slots).toBeTruthy());
  it('rejects 25:00', () => expect(validateNewsletterSettings({ ...ok, defaultSlots: ['25:00'] }).slots).toBeTruthy());
  it('rejects duplicates', () => expect(validateNewsletterSettings({ ...ok, defaultSlots: ['07:00', '07:00'] }).slots).toBeTruthy());
  it('rejects empty list', () => expect(validateNewsletterSettings({ ...ok, defaultSlots: [] }).slots).toBeTruthy());
  it('rejects more than 6', () =>
    expect(validateNewsletterSettings({ ...ok, defaultSlots: ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00'] }).slots).toBeTruthy());
  it('accepts exactly 6', () =>
    expect(validateNewsletterSettings({ ...ok, defaultSlots: ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00'] })).toEqual({}));
  it.each([14, 241, NaN, 30.5])('rejects duration %s', (d) => expect(validateNewsletterSettings({ ...ok, durationMin: d }).durationMin).toBeTruthy());
  it.each([15, 240])('accepts duration %s', (d) => expect(validateNewsletterSettings({ ...ok, durationMin: d })).toEqual({}));
});
