import { HIGHLIGHT_ROLE_DEFS } from '@/types';
import type { Assignment, AssignmentRole, Match } from '@/types';

export type HighlightRoleCode = (typeof HIGHLIGHT_ROLE_DEFS)[number]['code'];

const INACTIVE: ReadonlySet<string> = new Set(['cancelled', 'reassigned']);

/** Highlight role codes with no active assignment on the match (display order of HIGHLIGHT_ROLE_DEFS). */
export function missingRoles(
  match: Pick<Match, 'id'>,
  assignments: readonly Assignment[],
  roles: readonly AssignmentRole[],
): HighlightRoleCode[] {
  const filled = new Set(
    assignments.filter((a) => a.matchId === match.id && !INACTIVE.has(a.status)).map((a) => a.roleId),
  );
  return HIGHLIGHT_ROLE_DEFS.map((d) => d.code).filter(
    (code) => !roles.some((r) => r.code === code && filled.has(r.id)),
  );
}
