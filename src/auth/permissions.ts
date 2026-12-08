import type { SystemRole } from '@/types';

export type Action =
  | 'manageCatalog'
  | 'manageStaff'
  | 'manageAdBrands'
  | 'manageCompetition'
  | 'editMatch'
  | 'assign'
  | 'override'
  | 'import'
  | 'editOwnBusy'
  | 'editAnyBusy'
  | 'editTask'
  | 'viewReports';

const MATRIX: Record<Action, SystemRole[]> = {
  manageCatalog: ['admin'],
  manageStaff: ['admin'],
  manageAdBrands: ['admin', 'manager'],
  manageCompetition: ['admin', 'manager'],
  editMatch: ['admin', 'manager'],
  assign: ['admin', 'manager'],
  override: ['admin', 'manager'],
  import: ['admin', 'manager'],
  editOwnBusy: ['admin', 'manager', 'producer'],
  editAnyBusy: ['admin', 'manager'],
  editTask: ['admin', 'manager', 'producer'],
  viewReports: ['admin', 'manager', 'producer', 'viewer'],
};

/** Pure permission check. Note: producers editing tasks/publishing should be limited to their own records by the feature. */
export function roleCan(role: SystemRole | null | undefined, action: Action): boolean {
  return !!role && MATRIX[action].includes(role);
}

export const isManagerRole = (role?: SystemRole | null) => role === 'admin' || role === 'manager';
