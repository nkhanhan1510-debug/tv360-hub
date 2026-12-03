import { describe, expect, it } from 'vitest';
import { isRenderableImage } from '../lib/helpers';
import { compDraftFrom, validateIdentity } from './CompetitionFields';
import type { Competition } from '@/types';

const legacy = { name: 'A', shortName: 'A', primaryColor: '#112233', secondaryColor: '', logoUrl: 'http://old.example/logo.png' } as Competition;

describe('legacy http:// logo', () => {
  it('does not block saving when logo is unchanged', () => {
    const d = compDraftFrom(legacy);
    expect(validateIdentity(d, legacy.logoUrl).logoUrl).toBeUndefined();
  });
  it('rejects a newly entered http:// logo', () => {
    const d = { ...compDraftFrom(legacy), logoUrl: 'http://new.example/x.png' };
    expect(validateIdentity(d, legacy.logoUrl).logoUrl).toBeTruthy();
  });
  it('still tries to render http:// logos but not javascript:', () => {
    expect(isRenderableImage('http://old.example/logo.png')).toBe(true);
    expect(isRenderableImage('javascript:alert(1)')).toBe(false);
  });
  it('rejects a pasted data: URL over ~300KB but allows a small one', () => {
    const big = { ...compDraftFrom(legacy), logoUrl: 'data:image/png;base64,' + 'A'.repeat(310 * 1024) };
    expect(validateIdentity(big, '').logoUrl).toMatch(/quá lớn/);
    const small = { ...compDraftFrom(legacy), logoUrl: 'data:image/png;base64,' + 'A'.repeat(20 * 1024) };
    expect(validateIdentity(small, '').logoUrl).toBeUndefined();
  });
});
