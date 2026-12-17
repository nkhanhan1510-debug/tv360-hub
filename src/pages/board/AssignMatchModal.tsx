import { MatchAdMarks } from './MatchAdMarks';
import { useMemo, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { useCollection, useEntity, useLookup } from '@/data';
import { useAuth } from '@/auth';
import { Badge, Button, Modal, Select } from '@/components/ui';
import { CompetitionBadge, ConflictBadge, StaffAvatar, StatusBadge } from '@/components/shared';
import { cn } from '@/lib/cn';
import { staffWorkload, type WorkloadWithNewsletters } from '@/lib/conflicts';
import { formatVN, matchEnd, matchWeekStart, nightLabel } from '@/lib/time';
import type { ID } from '@/types';
import {
  assignStaff,
  assignableStaff,
  workloadExtra,
  changeRole,
  checkFor,
  matchAssignments,
  pickRoleId,
  roleIds,
  sortCandidates,
  unassign,
} from './assignmentActions';
import { useBoardContext, useOverrideFlow } from './shared';

/** Spec 4.3 — assign staff to one match. */
export function AssignMatchModal({ matchId, onClose }: { matchId: ID | null; onClose: () => void }) {
  const match = useEntity('matches', matchId);
  const ctx = useBoardContext();
  const roles = useCollection('assignmentRoles');
  const channels = useLookup('broadcastChannels');
  const { can } = useAuth();
  const canAssign = can('assign');
  const ov = useOverrideFlow();
  const { sorted: roleList } = useMemo(() => roleIds(roles), [roles]);
  const [roleId, setRoleId] = useState<string>('');

  const current = match ? matchAssignments(match.id, ctx.assignments) : [];
  const defaultRole = match ? pickRoleId(match.id, roles, ctx.assignments) : '';
  const effRole = roleId || defaultRole;

  const candidates = useMemo(() => {
    if (!match) return [];
    const ws = matchWeekStart(match.startAt);
    return sortCandidates(
      assignableStaff(ctx.staff).map((s) => {
        const extra = workloadExtra(ctx);
        const wl = extra ? staffWorkload(s.id, ws, ctx.matches, ctx.assignments, undefined, extra) : staffWorkload(s.id, ws, ctx.matches, ctx.assignments);
        const total: number = extra ? (wl as WorkloadWithNewsletters).totalHours : wl.hours;
        return { staff: s, result: checkFor(ctx, match, s), matches: wl.matches, hours: total };
      }),
    );
  }, [match, ctx]);

  if (!match) return null;
  const night = nightLabel(match.startAt);
  const roleOptions = roleList.map((r) => ({ value: r.id, label: r.name }));

  const doAssign = (staffId: ID, name: string) =>
    ov.run(`Phân công ${name} cho ${match.title}`, (override) =>
      assignStaff({ matchId: match.id, staffId, roleId: effRole, override, canOverride: can('override') }),
      () => setRoleId(''),
      `Đã phân công ${name} (bản nháp)`,
    );

  return (
    <Modal open={!!matchId} onClose={onClose} size="lg" title={match.title} description="Phân công chi tiết trận">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <CompetitionBadge competitionId={match.competitionId} />
          <span className="font-medium">
            {formatVN(match.startAt, 'EEEE dd/MM/yyyy HH:mm')} – {formatVN(matchEnd(match), 'HH:mm')}
          </span>
          {night && <Badge variant="primary">{night}</Badge>}
          <StatusBadge kind="match" status={match.status} />
          <MatchAdMarks match={match} />
          {match.channelIds.map((c) => (
            <Badge key={c} variant="outline">
              {channels.get(c)?.name ?? c}
            </Badge>
          ))}
          <Badge variant={current.length >= (match.requiredStaff || 1) ? 'success' : 'warning'}>
            {current.length}/{match.requiredStaff || 1} người
          </Badge>
        </div>

        <div>
          <h4 className="mb-2 text-sm font-semibold">Đang phân công</h4>
          {current.length === 0 && <p className="text-sm text-fg-muted">Chưa có ai.</p>}
          <div className="space-y-2">
            {current.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
                <StaffAvatar staffId={a.staffId} showName />
                <StatusBadge kind="assignment" status={a.status} />
                {a.hasConflict && <ConflictBadge level="error" issues={a.conflictDetails ?? []} />}
                {a.overrideReason && (
                  <Badge variant="danger" title={a.overrideReason}>
                    Ghi đè xung đột: {a.overrideReason}
                  </Badge>
                )}
                <div className="ml-auto flex items-center gap-2">
                  <Select
                    className="h-8 w-36 text-xs"
                    value={a.roleId}
                    options={roleOptions}
                    disabled={!canAssign}
                    onChange={(e) => changeRole(a.id, e.target.value)}
                  />
                  {canAssign && (
                    <Button size="xs" variant="ghost" className="text-danger" icon={<Trash2 size={14} />} onClick={() => unassign(a.id)}>
                      Gỡ
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {canAssign && (
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Thành viên đang làm việc</h4>
              <div className="flex items-center gap-2 text-xs">
                Vai trò
                <Select className="h-8 w-40 text-xs" value={effRole} options={roleOptions} onChange={(e) => setRoleId(e.target.value)} />
              </div>
            </div>
            <div className="divide-y divide-border rounded-md border border-border">
              {candidates.map((c) => {
                const inMatch = current.some((a) => a.staffId === c.staff.id);
                const lvl = c.result.level;
                return (
                  <div
                    key={c.staff.id}
                    className={cn(
                      'flex flex-wrap items-center gap-2 px-3 py-2',
                      lvl === 'ok' && 'bg-success-soft/30',
                      lvl === 'warn' && 'bg-warning-soft/30',
                      (lvl === 'error' || lvl === 'blocked') && 'bg-danger-soft/30',
                    )}
                  >
                    <StaffAvatar staff={c.staff} showName className="w-32" />
                    <ConflictBadge level={lvl} issues={c.result.issues} />
                    <span className="text-xs text-fg-muted">
                      {c.matches} trận · {c.hours.toFixed(1)}h tuần này
                    </span>
                    <div className="hidden min-w-0 flex-1 truncate text-xs text-fg-muted md:block">
                      {c.result.issues.map((i) => i.message).join(' · ')}
                    </div>
                    <Button
                      size="xs"
                      className="ml-auto"
                      variant={lvl === 'ok' ? 'primary' : 'outline'}
                      icon={<UserPlus size={14} />}
                      disabled={inMatch || lvl === 'blocked'}
                      onClick={() => doAssign(c.staff.id, c.staff.displayName)}
                    >
                      {inMatch ? 'Đã chọn' : 'Phân công'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {ov.dialog}
    </Modal>
  );
}
