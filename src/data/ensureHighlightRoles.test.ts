// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { db, loadAll } from './store';
import { clearLocalStorage } from './localAdapter';
import { ensureHighlightRoles } from './ensureHighlightRoles';

const LEGACY = ['hl_cut', 'km_fbyt', 'poster', 'km_tiktok'];
const role = (code: string) => db.list('assignmentRoles').find((r) => r.code === code)!;

function legacyRoles() {
  return LEGACY.map((code, i) => db.insert('assignmentRoles', { name: code, code, sortOrder: i, isActive: true }));
}
function asg(matchId: string, staffId: string, roleId: string, createdAt: string) {
  const a = db.insert('assignments', { matchId, staffId, roleId, status: 'published', hasConflict: false } as never);
  return db.update('assignments', a.id, { createdAt } as never)!;
}

describe('ensureHighlightRoles', () => {
  beforeEach(async () => {
    clearLocalStorage();
    await loadAll();
  });

  it('creates main/support roles and is idempotent', () => {
    expect(ensureHighlightRoles()).toHaveLength(2);
    expect(ensureHighlightRoles()).toHaveLength(0);
    expect(db.list('assignmentRoles')).toHaveLength(2);
    expect(role('main').name).toBe('Phụ trách chính');
    expect(role('support').name).toBe('Hỗ trợ');
  });

  it('adopts legacy "Trực chính" / "Hỗ trợ" rows instead of duplicating', () => {
    const main = db.insert('assignmentRoles', { name: 'Trực chính', sortOrder: 0, isActive: true });
    db.insert('assignmentRoles', { name: 'Hỗ trợ', sortOrder: 1, isActive: true });
    expect(ensureHighlightRoles()).toHaveLength(0);
    expect(role('main').id).toBe(main.id);
    expect(db.list('assignmentRoles')).toHaveLength(2);
  });

  it('deactivates the 4 legacy roles (no delete) and maps 1st -> main, 2nd -> support idempotently', () => {
    const [cut, km, poster] = legacyRoles();
    ensureHighlightRoles(); // roles + deactivate, nothing to migrate yet
    const first = asg('m1', 's1', poster.id, '2026-01-01T00:00:03Z');
    const second = asg('m1', 's2', cut.id, '2026-01-01T00:00:05Z');
    const third = asg('m1', 's3', km.id, '2026-01-01T00:00:07Z');
    ensureHighlightRoles();
    const get = (id: string) => db.get('assignments', id)!;
    expect(get(first.id).roleId).toBe(role('main').id);
    expect(get(second.id).roleId).toBe(role('support').id);
    expect(get(third.id).roleId).toBe(km.id); // 3rd+ untouched
    for (const c of LEGACY) expect(role(c).isActive).toBe(false);
    expect(db.list('assignmentRoles')).toHaveLength(6);
    ensureHighlightRoles();
    expect(get(first.id).roleId).toBe(role('main').id);
    expect(get(second.id).roleId).toBe(role('support').id);
    expect(get(third.id).roleId).toBe(km.id);
  });

  it('keeps one row when the same staff holds two highlight roles', () => {
    const [cut, km] = legacyRoles();
    ensureHighlightRoles();
    const a = asg('m1', 's1', cut.id, '2026-01-01T00:00:01Z');
    const b = asg('m1', 's1', km.id, '2026-01-01T00:00:02Z');
    ensureHighlightRoles();
    expect(db.get('assignments', a.id)!.roleId).toBe(role('main').id);
    expect(db.get('assignments', b.id)!.roleId).toBe(km.id);
  });
});
