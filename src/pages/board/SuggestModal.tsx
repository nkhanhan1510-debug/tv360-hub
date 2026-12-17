import { parallelLevelFor } from '@/lib/conflicts';
import { useEffect, useMemo, useState } from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import { db, useCollection, useLookup } from '@/data';
import { useAuth } from '@/auth';
import { Button, EmptyState, Modal, Select, Table, TBody, TD, TH, THead, TR, useToast } from '@/components/ui';
import { CompetitionBadge, ConflictBadge } from '@/components/shared';
import { suggestAssignments, type ConflictResult } from '@/lib/conflicts';
import { formatVN } from '@/lib/time';
import type { ID, Match } from '@/types';
import { assignStaff, assignableStaff, checkFor, roleIds } from './assignmentActions';
import { useBoardContext } from './shared';
import { MatchTitle } from '@/features/teamLogos';

interface Row {
  key: string;
  matchId: ID;
  staffId: ID;
  roleId: ID;
  reason: string;
}

/** Spec 4.5 — proposal table, editable, applied only on confirmation. */
export function SuggestModal({ open, targets, onClose }: { open: boolean; targets: Match[]; onClose: () => void }) {
  const ctx = useBoardContext();
  const roles = useCollection('assignmentRoles');
  const comps = useLookup('competitions');
  const { can } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const { main, support, sorted } = useMemo(() => roleIds(roles), [roles]);
  const staffOpts = useMemo(() => assignableStaff(ctx.staff).map((s) => ({ value: s.id, label: s.displayName })), [ctx.staff]);
  const matchById = useMemo(() => new Map(ctx.matches.map((m) => [m.id, m])), [ctx.matches]);

  useEffect(() => {
    if (!open) return;
    const sug = suggestAssignments({
      targets,
      staff: ctx.staff,
      allMatches: ctx.matches,
      assignments: ctx.assignments,
      busySlots: ctx.busySlots,
      confirmations: ctx.confirmations,
      settings: ctx.settings,
      newsletters: ctx.newsletters,
      newsletterTasks: ctx.newsletterTasks,
      shiftMinutes: ctx.shiftMinutes,
      newsletterShiftsByStaff: ctx.newsletterShiftsByStaff,
      parallelLevel: parallelLevelFor,
    });
    const seen = new Map<ID, number>();
    setRows(
      sug.map((s, i) => {
        const already = ctx.assignments.some((a) => a.matchId === s.matchId && a.status !== 'cancelled' && a.status !== 'reassigned');
        const n = seen.get(s.matchId) ?? 0;
        seen.set(s.matchId, n + 1);
        return { key: `${i}`, matchId: s.matchId, staffId: s.staffId, roleId: already || n > 0 ? support : main, reason: s.reason };
      }),
    );
    // only when opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /** level of each row given the rows before it (simulated). */
  const levels = useMemo(() => {
    const out = new Map<string, ConflictResult>();
    const working = [...ctx.assignments];
    rows.forEach((r, i) => {
      const m = matchById.get(r.matchId);
      const s = ctx.staff.find((x) => x.id === r.staffId);
      if (!m || !s) return;
      out.set(r.key, checkFor({ ...ctx, assignments: working }, m, s));
      working.push({ id: `sim-${i}`, matchId: m.id, staffId: s.id, roleId: r.roleId, status: 'draft', hasConflict: false, createdAt: '', updatedAt: '' });
    });
    return out;
  }, [rows, ctx, matchById]);

  const unfilled = targets.filter((m) => {
    const have = ctx.assignments.filter((a) => a.matchId === m.id && a.status !== 'cancelled' && a.status !== 'reassigned').length;
    return have + rows.filter((r) => r.matchId === m.id).length < (m.requiredStaff || 1);
  });

  const apply = () => {
    let ok = 0;
    const failed: string[] = [];
    for (const r of rows) {
      const res = assignStaff({ matchId: r.matchId, staffId: r.staffId, roleId: r.roleId, canOverride: can('override') });
      if (res.ok) ok++;
      else failed.push(`${matchById.get(r.matchId)?.title ?? ''} – ${db.get('staff', r.staffId)?.displayName ?? ''}: ${res.message}`);
    }
    if (ok) toast.success(`Đã tạo ${ok} phân công nháp`, 'Bấm "Công bố lịch tuần" để gửi thông báo');
    if (failed.length) toast.error(`${failed.length} dòng không áp dụng được (cần ghi đè thủ công)`, failed.join('\n'));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        <span className="inline-flex items-center gap-2">
          <Sparkles size={18} className="text-primary" /> Đề xuất phân công tự động
        </span>
      }
      description="Gợi ý: người rảnh, ít giờ trực, ưu tiên người thường phụ trách giải, gom trận cùng giờ. Chỉnh sửa rồi bấm Áp dụng — không tự lưu."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={apply} disabled={!rows.length}>
            Áp dụng {rows.length} phân công
          </Button>
        </>
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="Không có đề xuất" description="Không còn trận thiếu người hoặc không có thành viên rảnh phù hợp." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Trận</TH>
              <TH>Thành viên</TH>
              <TH>Vai trò</TH>
              <TH>Trạng thái</TH>
              <TH>Lý do</TH>
              <TH />
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => {
              const m = matchById.get(r.matchId);
              const lv = levels.get(r.key);
              return (
                <TR key={r.key}>
                  <TD>
                    <div className="flex items-center gap-1.5">
                      <CompetitionBadge competition={m ? comps.get(m.competitionId) : null} />
                      <span className="text-xs tabular-nums">{m && formatVN(m.startAt, 'EEEEEE dd/MM HH:mm')}</span>
                    </div>
                    {m && <MatchTitle match={m} block className="text-sm" />}
                  </TD>
                  <TD>
                    <Select
                      className="h-8 w-36 text-xs"
                      value={r.staffId}
                      options={staffOpts}
                      onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, staffId: e.target.value, reason: 'Chỉnh tay' } : x)))}
                    />
                  </TD>
                  <TD>
                    <Select
                      className="h-8 w-32 text-xs"
                      value={r.roleId}
                      options={sorted.map((x) => ({ value: x.id, label: x.name }))}
                      onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, roleId: e.target.value } : x)))}
                    />
                  </TD>
                  <TD>{lv && <ConflictBadge level={lv.level} issues={lv.issues} />}</TD>
                  <TD className="text-xs text-fg-muted">{r.reason}</TD>
                  <TD>
                    <Button size="icon" variant="ghost" aria-label="Bỏ dòng" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                      <Trash2 size={14} />
                    </Button>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      {unfilled.length > 0 && (
        <p className="mt-3 text-sm text-warning">
          {unfilled.length} trận chưa tìm được đủ người rảnh: {unfilled.map((m) => m.title).join(', ')}
        </p>
      )}
    </Modal>
  );
}
