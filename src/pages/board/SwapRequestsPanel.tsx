import { useMemo } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { useCollection, useLookup, useSettings } from '@/data';
import { useAuth } from '@/auth';
import { Badge, Button, Card, CardHeader, EmptyState, Table, TBody, TD, TH, THead, TR } from '@/components/ui';
import { CompetitionBadge, ConflictBadge, StaffAvatar, StatusBadge } from '@/components/shared';
import { formatVN } from '@/lib/time';
import { checkFor, decideSwap } from './assignmentActions';
import { useBoardContext, useOverrideFlow } from './shared';
import { MatchTitle } from '@/features/teamLogos';

/** Manager: pending / accepted shift-swap requests + recent history. */
export function SwapRequestsPanel() {
  const reqs = useCollection('shiftSwapRequests');
  const assignments = useLookup('assignments');
  const matches = useLookup('matches');
  const staff = useLookup('staff');
  const settings = useSettings();
  const ctx = useBoardContext();
  const { can } = useAuth();
  const ov = useOverrideFlow();

  const open = useMemo(
    () => reqs.filter((r) => r.status === 'pending' || r.status === 'accepted').sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [reqs],
  );
  const history = useMemo(
    () => reqs.filter((r) => r.status !== 'pending' && r.status !== 'accepted').sort((a, b) => (b.resolvedAt ?? b.updatedAt).localeCompare(a.resolvedAt ?? a.updatedAt)).slice(0, 20),
    [reqs],
  );

  const renderRow = (r: (typeof reqs)[number], actions: boolean) => {
    const a = assignments.get(r.assignmentId);
    const m = a ? matches.get(a.matchId) : undefined;
    const to = staff.get(r.toStaffId);
    const res = m && to && actions ? checkFor(ctx, m, to, a?.id) : null;
    return (
      <TR key={r.id}>
        <TD>
          {m ? (
            <>
              <div className="flex items-center gap-1.5">
                <CompetitionBadge competitionId={m.competitionId} />
                <span className="text-xs tabular-nums">{formatVN(m.startAt, 'EEEEEE dd/MM HH:mm')}</span>
              </div>
              <MatchTitle match={m} block className="text-sm" />
            </>
          ) : (
            <span className="text-fg-muted">Ca không còn</span>
          )}
        </TD>
        <TD>
          <div className="flex items-center gap-1">
            <StaffAvatar staffId={r.fromStaffId} showName />
            <ArrowRight size={14} className="text-fg-muted" />
            <StaffAvatar staffId={r.toStaffId} showName />
          </div>
          {r.note && <div className="mt-0.5 text-xs text-fg-muted">“{r.note}”</div>}
        </TD>
        <TD>
          <StatusBadge kind="swap" status={r.status} />
        </TD>
        <TD>{res && <ConflictBadge level={res.level} issues={res.issues} />}</TD>
        <TD className="text-xs text-fg-muted">{formatVN(r.resolvedAt ?? r.createdAt, 'HH:mm dd/MM')}</TD>
        <TD>
          {actions && can('assign') && (
            <div className="flex justify-end gap-1">
              <Button
                size="xs"
                icon={<Check size={14} />}
                onClick={() =>
                  ov.run(
                    `Duyệt đổi ca ${staff.get(r.fromStaffId)?.displayName} → ${to?.displayName}`,
                    (override) => decideSwap(r.id, true, { canOverride: can('override'), override }),
                    undefined,
                    'Đã duyệt đổi ca',
                  )
                }
              >
                Duyệt
              </Button>
              <Button size="xs" variant="outline" icon={<X size={14} />} onClick={() => ov.run('', () => decideSwap(r.id, false, { canOverride: false }), undefined, 'Đã từ chối')}>
                Từ chối
              </Button>
            </div>
          )}
        </TD>
      </TR>
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Yêu cầu đổi ca đang chờ"
          description={
            settings.requireSwapApproval
              ? 'Bước duyệt của Manager đang BẬT: yêu cầu được người nhận đồng ý sẽ chờ duyệt tại đây.'
              : 'Bước duyệt đang TẮT: đổi ca tự áp dụng khi người nhận đồng ý (trừ khi có xung đột). Manager vẫn có thể duyệt/từ chối trực tiếp.'
          }
          actions={<Badge variant={settings.requireSwapApproval ? 'info' : 'outline'}>{settings.requireSwapApproval ? 'Cần duyệt' : 'Không cần duyệt'}</Badge>}
        />
        {open.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Không có yêu cầu đổi ca" />
          </div>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Trận</TH>
                <TH>Đổi</TH>
                <TH>Trạng thái</TH>
                <TH>Kiểm tra</TH>
                <TH>Thời gian</TH>
                <TH />
              </TR>
            </THead>
            <TBody>{open.map((r) => renderRow(r, true))}</TBody>
          </Table>
        )}
      </Card>
      {history.length > 0 && (
        <Card>
          <CardHeader title="Lịch sử gần đây" />
          <Table>
            <TBody>{history.map((r) => renderRow(r, false))}</TBody>
          </Table>
        </Card>
      )}
      {ov.dialog}
    </div>
  );
}
