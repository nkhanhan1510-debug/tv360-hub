import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { Assignment, AssignmentRole, Match, Staff } from '@/types';
import { assignStaff, unassign } from '../lib/ops';

interface Props {
  match: Match;
  role: AssignmentRole;
  /** active assignments of this match (any role) */
  assignments: Assignment[];
  staff: Staff[];
  canAssign: boolean;
  /** highlight the cell red (HOT match missing this role) */
  missing?: boolean;
}

/** Inline staff dropdown for one highlight role of one match. */
export function RoleCell({ match, role, assignments, staff, canAssign, missing }: Props) {
  const [error, setError] = useState<string | null>(null);
  const current = assignments.find((a) => a.roleId === role.id);
  const currentStaff = current ? staff.find((s) => s.id === current.staffId) : undefined;
  const [warn, setWarn] = useState<string | null>(null);
  const conflictMsg = current?.hasConflict ? (current.conflictDetails ?? []).map((i) => i.message).join('; ') || 'Xung đột lịch' : null;

  const onChange = (staffId: string) => {
    setError(null);
    setWarn(null);
    if (!staffId) {
      if (current) unassign(current);
      return;
    }
    const out = assignStaff(match, staffId, { roleId: role.id, canOverride: false });
    if (!out.ok) {
      setError(out.message ?? 'Không thể phân công');
      return;
    }
    const issues = (out.result?.issues ?? []).filter((i) => i.level !== 'ok');
    if (issues.length) setWarn(issues.map((i) => i.message).join('; '));
    if (current) unassign(current);
  };

  if (!canAssign)
    return (
      <span className={cn('text-xs', missing ? 'font-medium text-danger' : currentStaff ? '' : 'text-fg-muted')}>
        {currentStaff?.displayName ?? (missing ? 'Thiếu' : '—')}
      </span>
    );

  return (
    <div className="min-w-[96px]">
      <select
        aria-label={`${role.name} - ${match.title}`}
        className={cn('field h-7 w-full px-1 text-xs', missing && 'border-danger bg-red-50')}
        value={current?.staffId ?? ''}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{missing ? 'Thiếu' : '—'}</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.displayName}
          </option>
        ))}
      </select>
      {conflictMsg && (
        <div role="alert" className="mt-0.5 flex items-start gap-0.5 text-[10px] text-danger">
          <AlertTriangle size={10} className="mt-px shrink-0" /> {conflictMsg}
        </div>
      )}
      {warn && <div className="mt-0.5 text-[10px] text-warning">{warn}</div>}
      {error && (
        <div role="alert" className="mt-0.5 text-[10px] text-danger">
          {error}
        </div>
      )}
    </div>
  );
}
