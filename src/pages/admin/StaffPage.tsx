import { useMemo, useState } from 'react';
import { Pencil, Plus, UserCheck, UserX, Users } from 'lucide-react';
import { db, useCollection, useSettings } from '@/data';
import { useAuth } from '@/auth';
import { CompetitionBadge, FilterBar, SearchInput, StaffAvatar, normalizeVN } from '@/components/shared';
import { Badge, Button, EmptyState, PageHeader, Select, Table, TBody, TD, TH, THead, TR, Tooltip, useConfirm, useToast } from '@/components/ui';
import { staffWorkload, type WorkloadWithNewsletters } from '@/lib/conflicts';
import { weekLabel, weekStart } from '@/lib/time';
import { STAFF_STATUS_LABEL, SYSTEM_ROLE_LABEL, type Staff, type StaffStatus, type SystemRole } from '@/types';
import { cn } from '@/lib/cn';
import { StaffForm } from './components/StaffForm';

const STATUS_VARIANT: Record<StaffStatus, 'success' | 'warning' | 'outline'> = { active: 'success', on_leave: 'warning', left: 'outline' };

export default function StaffPage() {
  const staff = useCollection('staff');
  const matches = useCollection('matches');
  const assignments = useCollection('assignments');
  const newsletters = useCollection('newsletters');
  const newsletterTasks = useCollection('newsletterTasks');
  const shiftMinutes = useSettings().newsletter?.shiftMinutes;
  const { can, currentStaff } = useAuth();
  const canEdit = can('manageStaff');
  const toast = useToast();
  const confirm = useConfirm();

  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<Staff | 'new' | null>(null);
  const ws = weekStart(new Date());

  const workloads = useMemo(() => {
    const m = new Map<string, WorkloadWithNewsletters>();
    const extra = { newsletters, newsletterTasks, shiftMinutes };
    for (const s of staff) m.set(s.id, staffWorkload(s.id, ws, matches, assignments, undefined, extra));
    return m;
  }, [staff, matches, assignments, newsletters, newsletterTasks, shiftMinutes, ws]);

  const visible = useMemo(() => {
    const nq = normalizeVN(q.trim());
    return [...staff]
      .sort((a, b) => (a.status === 'left' ? 1 : 0) - (b.status === 'left' ? 1 : 0) || a.displayName.localeCompare(b.displayName, 'vi'))
      .filter((s) => {
        if (role && s.systemRole !== role) return false;
        if (status && s.status !== status) return false;
        if (nq && ![s.fullName, s.displayName, s.email ?? '', s.phone ?? ''].some((v) => normalizeVN(v).includes(nq))) return false;
        return true;
      });
  }, [staff, q, role, status]);

  const setStaffStatus = async (s: Staff, next: StaffStatus) => {
    if (next === 'left') {
      if (s.id === currentStaff?.id) {
        toast.error('Không thể ngừng hoạt động tài khoản của chính bạn');
        return;
      }
      const ok = await confirm({
        title: 'Ngừng hoạt động thành viên?',
        message: `"${s.fullName}" sẽ chuyển sang trạng thái "Đã nghỉ" và không thể được phân công mới. Lịch sử phân công vẫn được giữ.`,
        danger: true,
        confirmText: 'Xác nhận',
      });
      if (!ok) return;
    }
    db.update('staff', s.id, { status: next }, { action: next === 'active' ? 'activate' : 'deactivate' });
    toast.success(`Đã chuyển "${s.displayName}" sang "${STAFF_STATUS_LABEL[next]}"`);
  };

  const activeCount = staff.filter((s) => s.status === 'active').length;

  return (
    <div>
      <PageHeader
        title="Thành viên"
        description={`${activeCount} thành viên đang làm · Khối lượng ${weekLabel(ws)}. Tên hiển thị ngắn là duy nhất, dùng khi import cột "Phụ trách".`}
        actions={
          canEdit && (
            <Button icon={<Plus size={16} />} onClick={() => setEditing('new')}>
              Thêm thành viên
            </Button>
          )
        }
      />
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Tìm tên, email, SĐT…" className="min-w-[220px]" />
        <Select
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="Tất cả vai trò"
          options={(Object.keys(SYSTEM_ROLE_LABEL) as SystemRole[]).map((r) => ({ value: r, label: SYSTEM_ROLE_LABEL[r] }))}
        />
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          placeholder="Tất cả trạng thái"
          options={(Object.keys(STAFF_STATUS_LABEL) as StaffStatus[]).map((r) => ({ value: r, label: STAFF_STATUS_LABEL[r] }))}
        />
      </FilterBar>

      {visible.length === 0 ? (
        <EmptyState icon={<Users size={32} strokeWidth={1.5} />} title={staff.length ? 'Không tìm thấy thành viên phù hợp' : 'Chưa có thành viên'} />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Thành viên</TH>
              <TH>Liên hệ</TH>
              <TH>Vai trò</TH>
              <TH>Giải thường phụ trách</TH>
              <TH className="w-44">Tuần này</TH>
              <TH>Trạng thái</TH>
              {canEdit && <TH className="w-24 text-right">Thao tác</TH>}
            </TR>
          </THead>
          <TBody>
            {visible.map((s) => {
              const w = workloads.get(s.id)!;
              const pct = s.maxMatchesPerWeek > 0 ? Math.min(100, Math.round((w.matches / s.maxMatchesPerWeek) * 100)) : 0;
              const over = w.matches > s.maxMatchesPerWeek;
              return (
                <TR key={s.id} className={cn(s.status === 'left' && 'opacity-60')}>
                  <TD>
                    <div className="flex items-center gap-2">
                      <StaffAvatar staff={s} size="md" />
                      <div className="min-w-0">
                        <div className="font-medium">{s.displayName}</div>
                        <div className="truncate text-xs text-fg-muted">{s.fullName}</div>
                      </div>
                    </div>
                  </TD>
                  <TD>
                    <div className="text-sm">{s.email || <span className="text-fg-muted">—</span>}</div>
                    <div className="text-xs text-fg-muted">{s.phone || ''}</div>
                  </TD>
                  <TD>
                    <Badge variant={s.systemRole === 'admin' ? 'primary' : s.systemRole === 'manager' ? 'info' : 'default'}>{SYSTEM_ROLE_LABEL[s.systemRole]}</Badge>
                  </TD>
                  <TD>
                    <div className="flex max-w-[260px] flex-wrap gap-1">
                      {s.preferredCompetitionIds.length ? (
                        s.preferredCompetitionIds.map((id) => <CompetitionBadge key={id} competitionId={id} />)
                      ) : (
                        <span className="text-fg-muted">—</span>
                      )}
                    </div>
                  </TD>
                  <TD>
                    <Tooltip content={`${w.totalHours.toFixed(1)} giờ (trận ${w.hours.toFixed(1)} + bản tin ${w.newsletterHours.toFixed(1)}) · ${w.nightMatches} trận đêm · ${w.highPriority} trận ưu tiên cao`}>
                      <div className="w-36">
                        <div className="flex justify-between text-xs">
                          <span className={cn('font-medium', over && 'text-danger')}>
                            {w.matches}/{s.maxMatchesPerWeek} trận
                          </span>
                          <span className="text-fg-muted">{w.newsletterShifts > 0 && `${w.newsletterShifts} bản tin · `}{w.totalHours.toFixed(1)}h</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-muted">
                          <div
                            className={cn('h-full rounded-full', over ? 'bg-danger' : pct >= 80 ? 'bg-warning' : 'bg-success')}
                            style={{ width: `${over ? 100 : pct}%` }}
                          />
                        </div>
                      </div>
                    </Tooltip>
                  </TD>
                  <TD>
                    <Badge variant={STATUS_VARIANT[s.status]} dot>
                      {STAFF_STATUS_LABEL[s.status]}
                    </Badge>
                  </TD>
                  {canEdit && (
                    <TD className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="xs" variant="ghost" aria-label="Sửa" title="Sửa" onClick={() => setEditing(s)}>
                          <Pencil size={14} />
                        </Button>
                        {s.status === 'left' ? (
                          <Button size="xs" variant="ghost" aria-label="Kích hoạt lại" title="Kích hoạt lại" onClick={() => void setStaffStatus(s, 'active')}>
                            <UserCheck size={14} />
                          </Button>
                        ) : (
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label="Ngừng hoạt động"
                            title="Ngừng hoạt động (Đã nghỉ)"
                            onClick={() => void setStaffStatus(s, 'left')}
                          >
                            <UserX size={14} />
                          </Button>
                        )}
                      </div>
                    </TD>
                  )}
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <div className="mt-2 text-xs text-fg-muted">
        Hiển thị {visible.length}/{staff.length} thành viên
      </div>

      {editing && (
        <StaffForm
          staff={editing === 'new' ? null : editing}
          all={staff}
          onClose={() => setEditing(null)}
          onSaved={(name, isNew) => {
            toast.success(isNew ? `Đã thêm thành viên "${name}"` : `Đã cập nhật "${name}"`);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
