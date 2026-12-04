import { LEGACY_HIGHLIGHT_ROLE_CODES, MATCH_ROLE_DEFS } from '@/features/highlights/roles';
import type { Assignment, AssignmentRole } from '@/types';
import { db } from './store';

const LEGACY: ReadonlySet<string> = new Set(LEGACY_HIGHLIGHT_ROLE_CODES);
const LEGACY_NAMES: Record<string, string[]> = { main: ['trực chính', 'phụ trách chính'], support: ['hỗ trợ'] };
const isActive = (a: Assignment) => a.status !== 'cancelled' && a.status !== 'reassigned';

/**
 * Local mode (idempotent): make sure the `main` / `support` roles exist (adopting legacy un-coded
 * "Trực chính" / "Hỗ trợ"), deactivate the 4 legacy highlight roles, and move legacy highlight
 * assignments: per match, 1st -> main, 2nd -> support (free slots only; duplicates / 3rd+ untouched).
 * Returns the roles that were created.
 */
export function ensureHighlightRoles(): AssignmentRole[] {
  const created: AssignmentRole[] = [];
  const roleIds: Record<string, string> = {};
  for (const d of MATCH_ROLE_DEFS) {
    const all = db.list('assignmentRoles');
    let role = all.find((r) => r.code === d.code);
    if (!role) {
      const legacy = all
        .filter((r) => !r.code && LEGACY_NAMES[d.code].includes(r.name.trim().toLowerCase()))
        .sort((a, b) => a.sortOrder - b.sortOrder)[0];
      if (legacy) role = db.update('assignmentRoles', legacy.id, { code: d.code, name: d.name, isActive: true }, { log: false });
    }
    if (!role) {
      const maxOrder = all.reduce((m, r) => Math.max(m, r.sortOrder), -1);
      role = db.insert('assignmentRoles', { code: d.code, name: d.name, sortOrder: maxOrder + 1, isActive: true }, { log: false });
      created.push(role);
    }
    roleIds[d.code] = role.id;
  }

  const legacyRoles = db.list('assignmentRoles').filter((r) => r.code && LEGACY.has(r.code));
  for (const r of legacyRoles) if (r.isActive !== false) db.update('assignmentRoles', r.id, { isActive: false }, { log: false });
  const legacyIds = new Set(legacyRoles.map((r) => r.id));
  if (!legacyIds.size) return created;

  const active = db.list('assignments').filter(isActive);
  const byMatch = new Map<string, Assignment[]>();
  for (const a of active) (byMatch.get(a.matchId) ?? byMatch.set(a.matchId, []).get(a.matchId)!).push(a);
  for (const list of byMatch.values()) {
    const legacyList = list
      .filter((a) => legacyIds.has(a.roleId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    if (!legacyList.length) continue;
    const taken = new Set(list.filter((a) => a.roleId === roleIds.main || a.roleId === roleIds.support).map((a) => a.roleId));
    const holders = new Set(list.filter((a) => a.roleId === roleIds.main || a.roleId === roleIds.support).map((a) => a.staffId));
    const free = [roleIds.main, roleIds.support].filter((id) => !taken.has(id));
    for (const a of legacyList) {
      if (!free.length) break;
      if (holders.has(a.staffId)) continue;
      holders.add(a.staffId);
      db.update('assignments', a.id, { roleId: free.shift()! }, { log: false });
    }
  }
  return created;
}
