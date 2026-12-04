import type { Assignment, AssignmentRole, Match } from '@/types';

/** Roles shown in the Matches table: main is required, support is optional. */
export const MATCH_ROLE_DEFS = [
  { code: 'main', name: 'Phụ trách chính' },
  { code: 'support', name: 'Hỗ trợ' },
] as const;

export type HighlightRoleCode = (typeof MATCH_ROLE_DEFS)[number]['code'];

/** Legacy per-task highlight roles (inactive since migration 0010). */
export const LEGACY_HIGHLIGHT_ROLE_CODES = ['hl_cut', 'km_fbyt', 'poster', 'km_tiktok'] as const;

/** Role codes a match must have filled. */
export const REQUIRED_ROLE_CODES: readonly HighlightRoleCode[] = ['main'];

const INACTIVE: ReadonlySet<string> = new Set(['cancelled', 'reassigned']);

const LEGACY_NAMES: Record<HighlightRoleCode, readonly string[]> = {
  main: ['phụ trách chính', 'trực chính'],
  support: ['hỗ trợ'],
};

/**
 * Resolve the main/support roles. Prefers code ('main'/'support'); falls back to normalised legacy
 * name so the UI works before migration 0010 sets the codes. Active roles win over inactive ones.
 */
export function resolveMatchRoles(roles: readonly AssignmentRole[]): Partial<Record<HighlightRoleCode, AssignmentRole>> {
  const sorted = [...roles].sort((a, b) => a.sortOrder - b.sortOrder);
  const pick = (code: HighlightRoleCode) => {
    const names = LEGACY_NAMES[code];
    const match = (r: AssignmentRole) => r.code === code || (!r.code && names.includes(r.name.trim().toLowerCase()));
    const byCode = (r: AssignmentRole) => r.code === code;
    const active = sorted.filter((r) => r.isActive !== false);
    return active.find(byCode) ?? active.find(match) ?? sorted.find(byCode) ?? sorted.find(match);
  };
  const main = pick('main');
  const support = pick('support');
  return { ...(main && { main }), ...(support && { support }) };
}

/** Required role codes with no active assignment on the match (unresolvable roles are never reported). */
export function missingRoles(
  match: Pick<Match, 'id'>,
  assignments: readonly Assignment[],
  roles: readonly AssignmentRole[],
): HighlightRoleCode[] {
  const resolved = resolveMatchRoles(roles);
  const filled = new Set(
    assignments.filter((a) => a.matchId === match.id && !INACTIVE.has(a.status)).map((a) => a.roleId),
  );
  return REQUIRED_ROLE_CODES.filter((code) => {
    const role = resolved[code];
    return !!role && !filled.has(role.id);
  });
}
