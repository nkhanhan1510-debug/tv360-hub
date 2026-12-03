// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { HIGHLIGHT_ROLE_DEFS } from '@/types';
import { db, loadAll } from './store';
import { clearLocalStorage } from './localAdapter';
import { ensureHighlightRoles } from './ensureHighlightRoles';

describe('ensureHighlightRoles', () => {
  beforeEach(async () => {
    clearLocalStorage();
    await loadAll();
  });

  it('adds the 4 highlight roles to a DB that lacks them', () => {
    db.insert('assignmentRoles', { name: 'Trực chính', sortOrder: 0, isActive: true });
    const created = ensureHighlightRoles();
    expect(created).toHaveLength(4);
    const codes = db.list('assignmentRoles').map((r) => r.code);
    for (const d of HIGHLIGHT_ROLE_DEFS) expect(codes).toContain(d.code);
  });

  it('is idempotent', () => {
    ensureHighlightRoles();
    expect(ensureHighlightRoles()).toHaveLength(0);
    expect(db.list('assignmentRoles')).toHaveLength(4);
  });

  it('only adds the missing ones', () => {
    db.insert('assignmentRoles', { name: 'Poster', code: 'poster', sortOrder: 0, isActive: true });
    expect(ensureHighlightRoles()).toHaveLength(3);
    expect(db.list('assignmentRoles').filter((r) => r.code === 'poster')).toHaveLength(1);
  });
});
