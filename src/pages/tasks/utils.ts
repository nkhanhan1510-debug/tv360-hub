import { useAuth } from '@/auth';
import { formatVN, fromLocalInput } from '@/lib/time';
import type { ID } from '@/types';

/** ISO → value for <input type="datetime-local"> (VN wall clock). */
export const isoToInput = (iso?: string | null) => (iso ? formatVN(iso, "yyyy-MM-dd'T'HH:mm") : '');
/** <input type="datetime-local"> value (VN wall clock) → ISO. Empty → null. */
export const inputToIso = (v: string): string | null => (v && v.length >= 16 ? fromLocalInput(v.slice(0, 10), v.slice(11, 16)) : null);

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);

/**
 * Permission helpers for tasks / publishing records.
 * - admin/manager: everything
 * - producer: only records assigned to / owned by themselves
 * - viewer: read only
 */
export function useOwnPerms() {
  const { can, isManager, currentStaff } = useAuth();
  const me = currentStaff?.id ?? null;
  const canEdit = can('editTask');
  return {
    me,
    isManager,
    canCreate: canEdit,
    canBulk: isManager,
    canEditOwned: (ownerId?: ID | null) => canEdit && (isManager || (!!me && ownerId === me)),
  };
}

/** Tailwind classes for overdue emphasis. */
export const OVERDUE_TEXT = 'text-danger font-semibold';
