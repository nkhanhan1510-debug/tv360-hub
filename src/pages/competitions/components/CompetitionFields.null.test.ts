import { describe, expect, it } from 'vitest';
import type { Competition } from '@/types';
import { compDraftFrom, compPayload, firstInvalid, validateIdentity, validateInfo } from './CompetitionFields';

const fromSupabase = {
  id: 'c1', name: 'UEFA Champions League 2026/27', shortName: 'UEFA Champions League 2026/27', sportId: 's1',
  groupName: null, description: null, logoUrl: null, secondaryColor: null, defaultDurationMin: null,
  primaryColor: '#64748B', licenseStatus: 'active', isActive: true, defaultChannelIds: [], defaultPlatformIds: [],
} as unknown as Competition;

describe('competition form with null-origin fields', () => {
  it('builds draft and validates without throwing', () => {
    const d = compDraftFrom(fromSupabase, '', [fromSupabase]);
    expect(d.groupName).toBe('');
    expect(d.shortName).toBe('UCL');
    expect(validateInfo(d, [fromSupabase], 'c1')).toEqual({});
    expect(validateIdentity(d, fromSupabase.logoUrl)).toEqual({});
  });
  it('does not throw on a raw null draft', () => {
    const d = { ...compDraftFrom(fromSupabase), shortName: null, logoUrl: null, defaultDurationMin: null } as never;
    expect(() => validateInfo(d, [fromSupabase], 'c1')).not.toThrow();
    expect(() => validateIdentity(d, null)).not.toThrow();
  });
  it('payload converts empty to null', () => {
    const p = compPayload(compDraftFrom(fromSupabase));
    expect(p).toMatchObject({ groupName: null, description: null, logoUrl: null, secondaryColor: null, defaultDurationMin: null });
  });
  it('firstInvalid picks the right tab', () => {
    expect(firstInvalid({ shortName: 'x' })).toEqual({ tab: 'info', label: 'Tên ngắn' });
    expect(firstInvalid({ primaryColor: 'x' })?.tab).toBe('identity');
  });
});
