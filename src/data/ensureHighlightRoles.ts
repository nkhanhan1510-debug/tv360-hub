import { HIGHLIGHT_ROLE_DEFS, type AssignmentRole } from '@/types';
import { db } from './store';

/**
 * Local mode: add any missing highlight roles (matched by `code`) to an existing DB.
 * Idempotent. Returns the roles that were created.
 */
export function ensureHighlightRoles(): AssignmentRole[] {
  const existing = db.list('assignmentRoles');
  const have = new Set(existing.map((r) => r.code).filter(Boolean));
  const missing = HIGHLIGHT_ROLE_DEFS.filter((d) => !have.has(d.code));
  if (!missing.length) return [];
  const maxOrder = existing.reduce((m, r) => Math.max(m, r.sortOrder), -1);
  return db.insertMany(
    'assignmentRoles',
    missing.map((d, i) => ({ code: d.code, name: d.name, sortOrder: maxOrder + 1 + i, isActive: true })),
    { log: false },
  );
}
