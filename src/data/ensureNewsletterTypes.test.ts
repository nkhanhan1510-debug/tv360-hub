// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { db, loadAll } from './store';
import { clearLocalStorage } from './localAdapter';
import { ensureNewsletterTypes } from './ensureNewsletterTypes';

const ins = (name: string) => db.insert('newsletterTypes', { name, color: '#000', active: true, sortOrder: 0 } as never);
const names = () => db.list('newsletterTypes').map((t) => t.name).sort();

describe('ensureNewsletterTypes', () => {
  beforeEach(async () => {
    clearLocalStorage();
    await loadAll();
  });

  it('renames old types in place keeping ids (case/accent/space-insensitive)', () => {
    const a = ins('  Bản tin bóng đá quốc tế ');
    const b = ins('ban tin BONG DA viet  nam');
    expect(ensureNewsletterTypes()).toBe(2);
    expect(db.get('newsletterTypes', a.id)!.name).toBe('Bản tin Sáng');
    expect(db.get('newsletterTypes', b.id)!.name).toBe('Bản tin Chiều');
  });

  it('is idempotent', () => {
    ins('Bản tin bóng đá quốc tế');
    expect(ensureNewsletterTypes()).toBe(1);
    expect(ensureNewsletterTypes()).toBe(0);
  });

  it('skips when target name already exists and never deletes', () => {
    ins('Bản tin Sáng');
    ins('Bản tin bóng đá quốc tế');
    ins('Khác');
    expect(ensureNewsletterTypes()).toBe(0);
    expect(names()).toEqual(['Bản tin Sáng', 'Bản tin bóng đá quốc tế', 'Khác']);
  });
});
