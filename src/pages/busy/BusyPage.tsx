import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, CalendarDays, Copy, Grid3x3, Plus, Search } from 'lucide-react';
import { useCollection, useLookup, useSettings } from '@/data';
import { useAuth } from '@/auth';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Input, PageHeader, Select, Tabs, useConfirm, useToast } from '@/components/ui';
import { DateRangeNav, StaffAvatar } from '@/components/shared';
import { cn } from '@/lib/cn';
import { isActiveAssignment, isActiveMatch } from '@/lib/conflicts';
import { addWeeksStr, formatVN, fromLocalInput, localDateStr, dutyDateStr, nowISO, weekDays, weekStart, weekdayVN } from '@/lib/time';
import type { BusySlot, ID, Match } from '@/types';
import {
  assignableStaff,
  busyDeadline,
  busyOnDay,
  confirmWeek,
  copyWeekSlots,
  createBusySlots,
  isAfterDeadline,
  presenceAt,
  slotsInWeek,
  type PresenceRow,
} from '@/pages/board/assignmentActions';
import { useBoardContext } from '@/pages/board/shared';
import { BusyEditModal, type BusyDraft } from './BusyEditModal';
import { WeekGrid } from './WeekGrid';

type Tab = 'mine' | 'matrix' | 'lookup';

export default function BusyPage() {
  const [params, setParams] = useSearchParams();
  const { currentStaff, can } = useAuth();
  const canAny = can('editAnyBusy');
  const canOwn = can('editOwnBusy');
  const ws = params.get('week') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('week')!) ? weekStart(params.get('week')!) : weekStart(new Date());
  // 'manager' is the Dashboard alias for the team matrix view
  const rawTab = params.get('tab');
  const tabParam = (rawTab === 'manager' || rawTab === 'team' ? 'matrix' : rawTab) as Tab | null;
  const tab: Tab = tabParam && ['mine', 'matrix', 'lookup'].includes(tabParam) && (tabParam === 'mine' || canAny) ? tabParam : 'mine';
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    p.set(k, v);
    setParams(p, { replace: true });
  };

  const [staffIdSel, setStaffIdSel] = useState<ID>('');
  const staffId = (canAny && staffIdSel) || currentStaff?.id || '';
  const editable = !!staffId && (canAny || (canOwn && staffId === currentStaff?.id));

  const items = [
    { value: 'mine' as Tab, label: canAny ? 'Lịch tuần thành viên' : 'Lịch bận của tôi', icon: <CalendarDays size={15} /> },
    ...(canAny
      ? [
          { value: 'matrix' as Tab, label: 'Ma trận team', icon: <Grid3x3 size={15} /> },
          { value: 'lookup' as Tab, label: 'Tra cứu nhanh', icon: <Search size={15} /> },
        ]
      : []),
  ];

  return (
    <div>
      <PageHeader title="Lịch bận" description="Đăng ký khoảng thời gian bận — Manager phân công trận dựa trên lịch này">
        <DateRangeNav value={ws} onChange={(v) => setParam('week', v)} />
        <Tabs<Tab> items={items} value={tab} onChange={(v) => setParam('tab', v)} />
      </PageHeader>
      {tab === 'mine' && (
        <PersonalView ws={ws} staffId={staffId} editable={editable} staffPicker={canAny ? <StaffPicker value={staffId} onChange={setStaffIdSel} /> : null} />
      )}
      {tab === 'matrix' && canAny && (
        <MatrixView
          ws={ws}
          onOpenStaff={(id) => {
            setStaffIdSel(id);
            setParam('tab', 'mine');
          }}
        />
      )}
      {tab === 'lookup' && canAny && <LookupView ws={ws} />}
    </div>
  );
}

function StaffPicker({ value, onChange }: { value: ID; onChange: (id: ID) => void }) {
  const staff = useCollection('staff');
  const opts = assignableStaff(staff)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'))
    .map((s) => ({ value: s.id, label: s.displayName }));
  return <Select className="h-8 w-40 text-xs" value={value} options={opts} onChange={(e) => onChange(e.target.value)} />;
}

// ---------- Personal weekly grid ----------
function PersonalView({ ws, staffId, editable, staffPicker }: { ws: string; staffId: ID; editable: boolean; staffPicker: ReactNode }) {
  const ctx = useBoardContext();
  const settings = useSettings();
  const toast = useToast();
  const confirm = useConfirm();
  const { currentStaff } = useAuth();
  const [draft, setDraft] = useState<BusyDraft | null>(null);
  const [editingId, setEditingId] = useState<ID | null>(null);

  const mySlots = useMemo(() => ctx.busySlots.filter((b) => b.staffId === staffId), [ctx.busySlots, staffId]);
  const weekSlots = useMemo(() => slotsInWeek(mySlots, ws).sort((a, b) => a.startAt.localeCompare(b.startAt)), [mySlots, ws]);
  const myAssignments = useMemo(() => ctx.assignments.filter((a) => a.staffId === staffId), [ctx.assignments, staffId]);
  const conf = ctx.confirmations.find((c) => c.staffId === staffId && c.weekStart === ws);
  const deadline = busyDeadline(ws, settings);
  const late = isAfterDeadline(ws, settings);
  const staffName = ctx.staff.find((s) => s.id === staffId)?.displayName ?? '';
  const isSelf = staffId === currentStaff?.id;
  const editing = editingId ? ctx.busySlots.find((b) => b.id === editingId) ?? null : null;

  if (!staffId) return <EmptyState title="Không xác định được thành viên" />;

  const copyPrev = async () => {
    const prev = addWeeksStr(ws, -1);
    const rows = copyWeekSlots(mySlots, mySlots, prev);
    if (!rows.length) return toast.info('Tuần trước không có lịch bận mới để sao chép');
    const ok = await confirm({
      title: 'Sao chép lịch tuần trước?',
      message: `Thêm ${rows.length} khung bận từ tuần ${formatVN(fromLocalInput(prev, '12:00'), 'dd/MM')} sang tuần này.`,
      confirmText: 'Sao chép',
    });
    if (!ok) return;
    const r = createBusySlots(rows);
    if (r.conflicts) toast.warning(`Đã sao chép ${r.slots.length} khung`, `${r.conflicts} ca trực bị trùng — đã báo Manager`);
    else toast.success(`Đã sao chép ${r.slots.length} khung bận`);
  };

  const doConfirm = async () => {
    if (late) {
      const ok = await confirm({
        title: 'Đã quá hạn chốt',
        message: `Hạn chốt là ${formatVN(deadline)}. Xác nhận sẽ được đánh dấu "muộn" và báo cho Manager.`,
        confirmText: 'Vẫn xác nhận',
      });
      if (!ok) return;
    }
    confirmWeek(staffId, ws);
    toast.success('Đã xác nhận lịch tuần', late ? 'Đánh dấu xác nhận muộn' : undefined);
  };

  const defaultDraft = (): BusyDraft => {
    const d = weekDays(ws).find((x) => x >= localDateStr(nowISO())) ?? ws;
    return { staffId, startAt: fromLocalInput(d, '18:00'), endAt: fromLocalInput(d, '21:00') };
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
      <Card className="min-w-0">
        <CardHeader
          title={isSelf ? 'Lịch tuần của tôi' : `Lịch tuần của ${staffName}`}
          description={`Hạn chốt đăng ký: ${formatVN(deadline, 'EEEE HH:mm dd/MM')}${late ? ' (đã qua — đăng ký mới sẽ bị đánh dấu muộn)' : ''}`}
          actions={
            <>
              {staffPicker}
              {editable && (
                <>
                  <Button size="sm" variant="outline" icon={<Copy size={14} />} onClick={copyPrev}>
                    Sao chép lịch tuần trước
                  </Button>
                  <Button size="sm" icon={<Plus size={14} />} onClick={() => setDraft(defaultDraft())}>
                    Thêm lịch bận
                  </Button>
                </>
              )}
            </>
          }
        />
        <WeekGrid
          weekStartStr={ws}
          busySlots={weekSlots}
          assignments={myAssignments}
          matches={ctx.matches}
          editable={editable}
          onCreate={(startAt, endAt) => setDraft({ staffId, startAt, endAt })}
          onEdit={(b) => setEditingId(b.id)}
        />
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader title="Xác nhận lịch tuần" />
          <CardBody className="space-y-3">
            {conf ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant={conf.isLate ? 'warning' : 'success'}>{conf.isLate ? 'Đã xác nhận (muộn)' : 'Đã xác nhận'}</Badge>
                <span className="text-xs text-fg-muted">{formatVN(conf.confirmedAt)}</span>
              </div>
            ) : (
              <Badge variant="warning">Chưa xác nhận</Badge>
            )}
            <p className="text-xs text-fg-muted">
              Bấm xác nhận khi đã đăng ký xong lịch bận cho tuần này. Sau hạn chốt vẫn sửa được nhưng sẽ bị đánh dấu "Đăng ký muộn".
            </p>
            {editable && (
              <Button className="w-full" icon={<CalendarCheck size={16} />} onClick={doConfirm} variant={conf ? 'outline' : 'primary'}>
                {conf ? 'Xác nhận lại' : 'Xác nhận lịch tuần'}
              </Button>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={`Khung bận tuần này (${weekSlots.length})`} />
          <div className="divide-y divide-border">
            {weekSlots.length === 0 && <p className="p-4 text-sm text-fg-muted">Chưa đăng ký khung bận nào — rảnh cả tuần.</p>}
            {weekSlots.map((b) => (
              <button key={b.id} onClick={() => setEditingId(b.id)} className="block w-full px-4 py-2 text-left text-sm hover:bg-bg-muted">
                <div className="font-medium">
                  {formatVN(b.startAt, 'EEEEEE dd/MM HH:mm')} → {formatVN(b.endAt, localDateStr(b.endAt) === localDateStr(b.startAt) ? 'HH:mm' : 'EEEEEE dd/MM HH:mm')}
                </div>
                <div className="flex flex-wrap items-center gap-1 text-xs text-fg-muted">
                  {b.reason || '—'}
                  {b.isLate && <Badge variant="warning">Muộn</Badge>}
                  {b.recurrenceRule && <Badge variant="info">Lặp</Badge>}
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      <BusyEditModal draft={draft} onClose={() => setDraft(null)} />
      <BusyEditModal slot={editing} readOnly={!editable} onClose={() => setEditingId(null)} />
    </div>
  );
}

// ---------- Manager matrix ----------
function MatrixView({ ws, onOpenStaff }: { ws: string; onOpenStaff: (id: ID) => void }) {
  const ctx = useBoardContext();
  const comps = useLookup('competitions');
  const days = useMemo(() => weekDays(ws), [ws]);
  const staffRows = useMemo(() => assignableStaff(ctx.staff).sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi')), [ctx.staff]);
  const matchById = useMemo(() => new Map(ctx.matches.map((m) => [m.id, m])), [ctx.matches]);
  const [editingId, setEditingId] = useState<ID | null>(null);
  const [draft, setDraft] = useState<BusyDraft | null>(null);
  const editing: BusySlot | null = editingId ? ctx.busySlots.find((b) => b.id === editingId) ?? null : null;
  const confirmedCount = staffRows.filter((s) => ctx.confirmations.some((c) => c.staffId === s.id && c.weekStart === ws)).length;

  return (
    <Card>
      <CardHeader
        title="Ma trận lịch bận & ca trực"
        description={`${confirmedCount}/${staffRows.length} thành viên đã xác nhận lịch tuần`}
        actions={
          <div className="flex flex-wrap gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded bg-gray-400" /> Bận
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded bg-primary" /> Ca trực (màu giải)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded border border-border bg-surface" /> Trống
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded border-2 border-dashed border-warning" /> Chưa xác nhận
            </span>
          </div>
        }
      />
      <div className="scrollbar-thin overflow-x-auto">
        <table className="w-full min-w-[900px] table-fixed border-separate border-spacing-0 text-xs">
          <thead>
            <tr className="bg-bg-muted">
              <th className="sticky left-0 z-10 w-40 border-b border-border bg-bg-muted p-2 text-left">Thành viên</th>
              {days.map((d) => (
                <th key={d} className="border-b border-border p-2">
                  {weekdayVN(d + 'T12:00:00+07:00')} {d.slice(8)}/{d.slice(5, 7)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {staffRows.map((s) => {
              const conf = ctx.confirmations.find((c) => c.staffId === s.id && c.weekStart === ws);
              const duty = ctx.assignments
                .filter((a) => a.staffId === s.id && isActiveAssignment(a))
                .map((a) => matchById.get(a.matchId))
                .filter((m): m is Match => !!m && isActiveMatch(m))
                .sort((a, b) => a.startAt.localeCompare(b.startAt));
              return (
                <tr key={s.id}>
                  <td className="sticky left-0 z-10 border-b border-border bg-surface p-2 align-top">
                    <button onClick={() => onOpenStaff(s.id)} className="text-left hover:underline" title="Mở lịch tuần của thành viên">
                      <StaffAvatar staff={s} showName />
                    </button>
                    <div className="mt-1">
                      {conf ? (
                        <Badge variant={conf.isLate ? 'warning' : 'success'} size="sm">
                          {conf.isLate ? 'Xác nhận muộn' : 'Đã xác nhận'}
                        </Badge>
                      ) : (
                        <Badge variant="warning" size="sm">
                          Chưa xác nhận
                        </Badge>
                      )}
                    </div>
                  </td>
                  {days.map((d) => {
                    const busy = busyOnDay(ctx.busySlots, s.id, d);
                    const dayDuty = duty.filter((m) => dutyDateStr(m.startAt) === d);
                    return (
                      <td
                        key={d}
                        onDoubleClick={() => setDraft({ staffId: s.id, startAt: fromLocalInput(d, '18:00'), endAt: fromLocalInput(d, '21:00') })}
                        title="Nhấp đúp để thêm lịch bận"
                        className={cn(
                          'h-14 border-b border-l border-border p-1 align-top',
                          !conf && 'outline-dashed outline-2 -outline-offset-2 outline-warning/70',
                        )}
                      >
                        {busy.map((b) => (
                          <button
                            key={b.id}
                            onClick={() => setEditingId(b.id)}
                            className="mb-0.5 block w-full truncate rounded bg-gray-400/80 px-1 py-0.5 text-left text-[10px] text-white hover:bg-gray-500"
                            title={b.reason}
                          >
                            {localDateStr(b.startAt) === d ? formatVN(b.startAt, 'HH:mm') : '…'}–{localDateStr(b.endAt) === d ? formatVN(b.endAt, 'HH:mm') : '…'}{' '}
                            {b.reason}
                          </button>
                        ))}
                        {dayDuty.map((m) => {
                          const c = comps.get(m.competitionId);
                          return (
                            <div
                              key={m.id}
                              className="mb-0.5 truncate rounded px-1 py-0.5 text-[10px] text-white"
                              style={{ backgroundColor: c?.primaryColor ?? '#64748b' }}
                              title={m.title}
                            >
                              {formatVN(m.startAt, 'HH:mm')} {c?.shortName} · {m.title}
                            </div>
                          );
                        })}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="p-2 text-[11px] text-fg-muted">Nhấp đúp vào ô để thêm lịch bận cho thành viên · click khung xám để sửa/xóa · click tên để mở lưới tuần.</p>
      <BusyEditModal slot={editing} onClose={() => setEditingId(null)} />
      <BusyEditModal draft={draft} onClose={() => setDraft(null)} />
    </Card>
  );
}

// ---------- Quick lookup ----------
function LookupView({ ws }: { ws: string }) {
  const ctx = useBoardContext();
  const comps = useLookup('competitions');
  const today = localDateStr(nowISO());
  const [date, setDate] = useState(weekDays(ws).includes(today) ? today : ws);
  const [time, setTime] = useState('18:00');
  const at = useMemo(() => (date && time ? new Date(fromLocalInput(date, time)) : null), [date, time]);
  const rows = useMemo(() => (at && !isNaN(at.getTime()) ? presenceAt(at, ctx) : []), [at, ctx]);

  const col = (title: string, tone: string, list: PresenceRow[], render: (r: PresenceRow) => ReactNode) => (
    <Card>
      <CardHeader title={<span className={tone}>{`${title} (${list.length})`}</span>} />
      <div className="divide-y divide-border">
        {list.length === 0 && <p className="p-4 text-sm text-fg-muted">Không có ai.</p>}
        {list.map((r) => (
          <div key={r.staff.id} className="px-4 py-2">
            <StaffAvatar staff={r.staff} showName />
            <div className="mt-0.5 text-xs text-fg-muted">{render(r)}</div>
          </div>
        ))}
      </div>
    </Card>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="flex flex-wrap items-end gap-3">
          <Input label="Ngày" type="date" value={date} onChange={(e) => setDate(e.target.value)} wrapperClassName="w-44" />
          <Input label="Giờ" type="time" value={time} onChange={(e) => setTime(e.target.value)} wrapperClassName="w-32" />
          {at && !isNaN(at.getTime()) && <span className="pb-2 text-sm font-medium">{formatVN(at, 'EEEE HH:mm dd/MM/yyyy')}</span>}
        </CardBody>
      </Card>
      <div className="grid gap-4 md:grid-cols-3">
        {col('Online (rảnh)', 'text-success', rows.filter((r) => r.state === 'online'), () => 'Có thể nhận trận')}
        {col('Offline (bận)', 'text-danger', rows.filter((r) => r.state === 'offline'), (r) =>
          r.busy ? `${formatVN(r.busy.startAt, 'HH:mm dd/MM')}–${formatVN(r.busy.endAt, 'HH:mm dd/MM')}${r.busy.reason ? ` · ${r.busy.reason}` : ''}` : '',
        )}
        {col('Đang trực trận khác', 'text-primary', rows.filter((r) => r.state === 'on_duty'), (r) =>
          r.matches.map((m) => `${comps.get(m.competitionId)?.shortName ?? ''} ${formatVN(m.startAt, 'HH:mm')} ${m.title}`).join(' · '),
        )}
      </div>
    </div>
  );
}
