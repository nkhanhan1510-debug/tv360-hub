import { MatchAdMarks } from './MatchAdMarks';
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CalendarCheck2, GitCompare, Repeat, Send, Sparkles, UserPlus, X } from 'lucide-react';
import { useCollection, useLookup } from '@/data';
import { useAuth } from '@/auth';
import { Badge, Button, Card, CardHeader, Checkbox, EmptyState, PageHeader, Select, Tabs, Tooltip, useConfirm, useToast } from '@/components/ui';
import { CompetitionBadge, ConflictBadge, DateRangeNav, StaffAvatar } from '@/components/shared';
import { cn } from '@/lib/cn';
import { isActiveAssignment, isActiveMatch, staffWorkload, type ConflictResult, type WorkloadExtra } from '@/lib/conflicts';
import { formatVN, localDateStr, dutyDateStr, weekDays, weekStart, weekdayVN } from '@/lib/time';
import type { Assignment, Competition, ID, Match } from '@/types';
import {
  assignStaff,
  assignableStaff,
  busyOnDay,
  checkFor,
  computeWeekDiff,
  matchesInWeek,
  missingStaff,
  moveAssignment,
  publishWeek,
  swappedAssignmentIds,
  unassign,
} from './assignmentActions';
import { AssignMatchModal } from './AssignMatchModal';
import { SuggestModal } from './SuggestModal';
import { SwapRequestsPanel } from './SwapRequestsPanel';
import { workloadExtra } from './assignmentLogic';
import { LEVEL_TINT, MatchChip, useBoardContext, useOverrideFlow } from './shared';
import { newsletterCellMap, type BoardNewsletterItem } from './boardNewsletters';
import { NewsletterChip } from './NewsletterChip';
import { MatchTitle } from '@/features/teamLogos';

type Tab = 'board' | 'diff' | 'swaps';
type DragData = { kind: 'match'; matchId: ID } | { kind: 'assignment'; assignmentId: ID; matchId: ID; staffId: ID };

/** Weekly workload incl. newsletters (zeros for newsletter fields when no newsletter data). */
function staffWorkloadWith(id: string, ws: string, ctx: ReturnType<typeof useBoardContext>, extra?: WorkloadExtra) {
  if (extra) return staffWorkload(id, ws, ctx.matches, ctx.assignments, undefined, extra);
  const w = staffWorkload(id, ws, ctx.matches, ctx.assignments);
  return { ...w, newsletterShifts: 0, newsletterHours: 0, totalShifts: w.matches, totalHours: w.hours };
}

export default function BoardPage() {
  const [params, setParams] = useSearchParams();
  const ws = params.get('week') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('week')!) ? weekStart(params.get('week')!) : weekStart(new Date());
  const tab = (['board', 'diff', 'swaps'].includes(params.get('tab') ?? '') ? params.get('tab') : 'board') as Tab;
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    p.set(k, v);
    setParams(p, { replace: true });
  };

  const ctx = useBoardContext();
  const comps = useLookup('competitions');
  const nlTypes = useLookup('newsletterTypes');
  const navigate = useNavigate();
  const publications = useCollection('schedulePublications');
  const swaps = useCollection('shiftSwapRequests');
  const { can, currentStaff } = useAuth();
  const canAssign = can('assign');
  const toast = useToast();
  const confirm = useConfirm();
  const ov = useOverrideFlow();

  const [compFilter, setCompFilter] = useState('');
  const [dayFilter, setDayFilter] = useState('');
  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [bulkStaff, setBulkStaff] = useState('');
  const [openMatch, setOpenMatch] = useState<ID | null>(null);
  const [suggestFor, setSuggestFor] = useState<Match[] | null>(null);
  const [drag, setDrag] = useState<DragData | null>(null);

  const days = useMemo(() => weekDays(ws), [ws]);
  const weekMatches = useMemo(() => matchesInWeek(ctx.matches, ws).filter(isActiveMatch), [ctx.matches, ws]);
  const lacking = useMemo(() => weekMatches.filter((m) => missingStaff(m, ctx.assignments) > 0), [weekMatches, ctx.assignments]);
  const lackingFiltered = lacking.filter((m) => (!compFilter || m.competitionId === compFilter) && (!dayFilter || dutyDateStr(m.startAt) === dayFilter));
  const staffRows = useMemo(() => assignableStaff(ctx.staff).sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi')), [ctx.staff]);
  const matchById = useMemo(() => new Map(ctx.matches.map((m) => [m.id, m])), [ctx.matches]);
  const workloads = useMemo(() => {
    const extra = workloadExtra(ctx);
    const out = new Map<string, ReturnType<typeof staffWorkloadWith>>();
    for (const s of staffRows) out.set(s.id, staffWorkloadWith(s.id, ws, ctx, extra));
    return out;
  }, [staffRows, ws, ctx]);
  const diff = useMemo(
    () => computeWeekDiff(ws, ctx.matches, ctx.assignments, publications, swappedAssignmentIds(swaps)),
    [ws, ctx.matches, ctx.assignments, publications, swaps],
  );
  const openSwaps = swaps.filter((s) => s.status === 'pending' || s.status === 'accepted').length;

  /** active assignments of this week grouped by staff|date */
  const cellMap = useMemo(() => {
    const ids = new Set(weekMatches.map((m) => m.id));
    const map = new Map<string, Assignment[]>();
    for (const a of ctx.assignments) {
      if (!isActiveAssignment(a) || !ids.has(a.matchId)) continue;
      const m = matchById.get(a.matchId)!;
      const k = `${a.staffId}|${dutyDateStr(m.startAt)}`;
      map.set(k, [...(map.get(k) ?? []), a]);
    }
    map.forEach((list) => list.sort((x, y) => matchById.get(x.matchId)!.startAt.localeCompare(matchById.get(y.matchId)!.startAt)));
    return map;
  }, [ctx.assignments, weekMatches, matchById]);

  /** newsletters each person holds this week, grouped by staff|duty date (same unit as the "N bản tin" count) */
  const nlCellMap = useMemo(() => newsletterCellMap(ctx.newsletters ?? [], ctx.newsletterTasks ?? [], days), [ctx.newsletters, ctx.newsletterTasks, days]);

  /** while dragging: conflict level of each staff for the dragged match */
  const dragLevels = useMemo(() => {
    if (!drag) return null;
    const m = matchById.get(drag.matchId);
    if (!m) return null;
    const out = new Map<ID, ConflictResult>();
    for (const s of staffRows) {
      out.set(s.id, checkFor(ctx, m, s, drag.kind === 'assignment' ? drag.assignmentId : undefined));
    }
    return out;
  }, [drag, matchById, staffRows, ctx]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const onDragStart = (e: DragStartEvent) => setDrag((e.active.data.current as DragData) ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    const data = e.active.data.current as DragData | undefined;
    setDrag(null);
    const over = e.over?.id ? String(e.over.id) : null;
    if (!data || !over || !canAssign) return;
    const m = matchById.get(data.matchId);
    if (!m) return;
    if (over === 'unassigned') {
      if (data.kind === 'assignment') {
        unassign(data.assignmentId);
        toast.info('Đã gỡ phân công', m.title);
      }
      return;
    }
    if (!over.startsWith('cell:')) return;
    const staffId = over.split(':')[1];
    const s = ctx.staff.find((x) => x.id === staffId);
    if (!s) return;
    if (data.kind === 'match') {
      ov.run(`Phân công ${s.displayName} cho ${m.title}`, (override) => assignStaff({ matchId: m.id, staffId, override, canOverride: can('override') }), undefined, `Đã phân công ${s.displayName} (nháp)`);
    } else if (data.staffId !== staffId) {
      ov.run(`Đổi ${m.title} sang ${s.displayName}`, (override) => moveAssignment(data.assignmentId, staffId, { canOverride: can('override'), override }), undefined, `Đã chuyển sang ${s.displayName} (nháp)`);
    }
  };

  const toggle = (id: ID) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const selectedMatches = lacking.filter((m) => selected.has(m.id));

  const bulkAssign = () => {
    const s = ctx.staff.find((x) => x.id === bulkStaff);
    if (!s) return;
    let ok = 0;
    const fails: string[] = [];
    for (const m of selectedMatches) {
      const r = assignStaff({ matchId: m.id, staffId: s.id, canOverride: can('override') });
      if (r.ok) ok++;
      else fails.push(`${m.title}: ${r.message}`);
    }
    if (ok) toast.success(`Đã gán ${ok} trận cho ${s.displayName} (nháp)`);
    if (fails.length) toast.error(`${fails.length} trận không gán được — mở trận để ghi đè`, fails.join('\n'));
    setSelected(new Set());
  };

  const doPublish = async () => {
    if (!currentStaff) return;
    if (!diff.added.length && !diff.removed.length) {
      toast.info('Không có thay đổi để công bố');
      return;
    }
    const ok = await confirm({
      title: 'Công bố lịch tuần?',
      message: `${diff.added.length} phân công mới, ${diff.removed.length} phân công bị gỡ. Thành viên liên quan sẽ nhận thông báo.`,
      confirmText: 'Công bố',
    });
    if (!ok) return;
    const res = publishWeek(ws, currentStaff.id);
    toast.success('Đã công bố lịch tuần', `Gửi thông báo cho ${res.notified} thành viên`);
  };

  const compOptions = useMemo(() => {
    const ids = [...new Set(weekMatches.map((m) => m.competitionId))];
    return ids.map((id) => ({ value: id, label: comps.get(id)?.shortName ?? comps.get(id)?.name ?? id }));
  }, [weekMatches, comps]);

  return (
    <div>
      <PageHeader
        title="Bảng phân công"
        description="Kéo trận vào thành viên để phân công · kéo giữa thành viên để đổi người · kéo về danh sách để gỡ"
        actions={
          canAssign && (
            <>
              <Button variant="outline" icon={<Sparkles size={16} />} onClick={() => setSuggestFor(selectedMatches.length ? selectedMatches : lacking)}>
                Đề xuất tự động{selectedMatches.length ? ` (${selectedMatches.length})` : ''}
              </Button>
              <Button icon={<Send size={16} />} onClick={doPublish}>
                Công bố lịch tuần
                {diff.added.length + diff.removed.length > 0 && (
                  <span className="ml-1 rounded-full bg-white/25 px-1.5 text-xs">{diff.added.length + diff.removed.length}</span>
                )}
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <DateRangeNav value={ws} onChange={(v) => setParam('week', v)} />
          <Badge variant={diff.added.length ? 'warning' : 'success'}>
            {diff.added.length ? `${diff.added.length} bản nháp chưa công bố` : 'Không có bản nháp'}
          </Badge>
          {diff.lastPublication && (
            <span className="text-xs text-fg-muted">Công bố gần nhất: {formatVN(diff.lastPublication.publishedAt)}</span>
          )}
        </div>
        <Tabs<Tab>
          value={tab}
          onChange={(v) => setParam('tab', v)}
          items={[
            { value: 'board', label: 'Bảng phân công', icon: <CalendarCheck2 size={15} /> },
            { value: 'diff', label: 'So sánh bản nháp', icon: <GitCompare size={15} />, count: diff.added.length + diff.removed.length },
            { value: 'swaps', label: 'Đổi ca', icon: <Repeat size={15} />, count: openSwaps },
          ]}
        />
      </PageHeader>

      {tab === 'swaps' && <SwapRequestsPanel />}
      {tab === 'diff' && <DiffView added={diff.added} removed={diff.removed} matchById={matchById} comps={comps} />}

      {tab === 'board' && (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDrag(null)}>
          <div className="flex flex-col gap-4 lg:flex-row">
            {/* Left: matches lacking staff */}
            <UnassignedPanel active={drag?.kind === 'assignment'}>
              <div className="border-b border-border p-3">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Trận chưa đủ người</h3>
                  <Badge variant={lacking.length ? 'warning' : 'success'}>{lacking.length}</Badge>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Select className="h-8 text-xs" placeholder="Tất cả giải" value={compFilter} onChange={(e) => setCompFilter(e.target.value)} options={compOptions} />
                  <Select
                    className="h-8 text-xs"
                    placeholder="Cả tuần"
                    value={dayFilter}
                    onChange={(e) => setDayFilter(e.target.value)}
                    options={days.map((d) => ({ value: d, label: `${weekdayVN(d + 'T12:00:00+07:00')} ${d.slice(8)}/${d.slice(5, 7)}` }))}
                  />
                </div>
                {canAssign && selected.size > 0 && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <Select
                      className="h-8 flex-1 text-xs"
                      placeholder={`Gán ${selected.size} trận cho…`}
                      value={bulkStaff}
                      onChange={(e) => setBulkStaff(e.target.value)}
                      options={staffRows.map((s) => ({ value: s.id, label: s.displayName }))}
                    />
                    <Button size="sm" icon={<UserPlus size={14} />} disabled={!bulkStaff} onClick={bulkAssign}>
                      Gán
                    </Button>
                    <Button size="sm" variant="ghost" aria-label="Bỏ chọn" onClick={() => setSelected(new Set())}>
                      <X size={14} />
                    </Button>
                  </div>
                )}
              </div>
              <div className="scrollbar-thin max-h-[70vh] space-y-1.5 overflow-y-auto p-2">
                {drag?.kind === 'assignment' && (
                  <div className="rounded border-2 border-dashed border-primary p-3 text-center text-xs text-primary">Thả vào đây để gỡ phân công</div>
                )}
                {lackingFiltered.length === 0 && <EmptyState title="Đã đủ người" description="Tất cả trận trong bộ lọc đã được phân công đủ." />}
                {lackingFiltered.map((m) => (
                  <div key={m.id} className="flex items-start gap-1.5">
                    {canAssign && <Checkbox checked={selected.has(m.id)} onChange={() => toggle(m.id)} className="mt-2" aria-label="Chọn trận" />}
                    <DraggableBox id={`m:${m.id}`} data={{ kind: 'match', matchId: m.id }} disabled={!canAssign} className="flex-1">
                      <MatchChip
                        match={m}
                        competition={comps.get(m.competitionId)}
                        onClick={() => setOpenMatch(m.id)}
                        right={
                          <Badge variant="warning" size="sm">
                            thiếu {missingStaff(m, ctx.assignments)}
                          </Badge>
                        }
                      />
                    </DraggableBox>
                  </div>
                ))}
              </div>
            </UnassignedPanel>

            {/* Right: staff × days grid */}
            <Card className="min-w-0 flex-1 overflow-hidden">
              <div className="scrollbar-thin overflow-x-auto">
                <table className="w-full min-w-[900px] table-fixed border-collapse text-xs">
                  <thead>
                    <tr className="bg-bg-muted">
                      <th className="sticky left-0 z-10 w-36 border-b border-r border-border bg-bg-muted p-2 text-left">Thành viên</th>
                      {days.map((d) => (
                        <th key={d} className={cn('border-b border-border p-2 text-center', d === localDateStr(new Date()) && 'text-primary')}>
                          {weekdayVN(d + 'T12:00:00+07:00')} {d.slice(8)}/{d.slice(5, 7)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {staffRows.map((s) => {
                      const wl = workloads.get(s.id) ?? staffWorkloadWith(s.id, ws, ctx, workloadExtra(ctx));
                      const lv = dragLevels?.get(s.id);
                      const confirmed = ctx.confirmations.some((c) => c.staffId === s.id && c.weekStart === ws);
                      return (
                        <tr key={s.id} className={cn(lv && LEVEL_TINT[lv.level])}>
                          <td className={cn('sticky left-0 z-10 border-b border-r border-border bg-surface p-2 align-top', lv && LEVEL_TINT[lv.level])}>
                            <StaffAvatar staff={s} showName />
                            <div className="mt-1 text-[10px] text-fg-muted">
                              {wl.matches}/{s.maxMatchesPerWeek} trận{wl.newsletterShifts > 0 && ` · ${wl.newsletterShifts} bản tin`} · {wl.totalHours.toFixed(1)}h
                            </div>
                            {!confirmed && <div className="text-[10px] text-warning">Chưa xác nhận lịch</div>}
                            {lv && <ConflictBadge level={lv.level} issues={lv.issues} className="mt-1" />}
                          </td>
                          {days.map((d) => (
                            <Cell key={d} id={`cell:${s.id}:${d}`} tint={!!lv}>
                              {busyOnDay(ctx.busySlots, s.id, d).map((b) => (
                                <Tooltip key={b.id} content={b.reason || 'Bận'}>
                                  <div className="mb-1 w-full truncate rounded bg-gray-200 px-1 py-0.5 text-[10px] text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                                    Bận {formatVN(b.startAt, 'HH:mm')}–{formatVN(b.endAt, 'HH:mm')}
                                  </div>
                                </Tooltip>
                              ))}
                              {cellItems(cellMap.get(`${s.id}|${d}`) ?? [], nlCellMap.get(`${s.id}|${d}`) ?? [], matchById).map((e) => {
                                if (e.kind === 'nl') {
                                  const n = e.item.newsletter;
                                  return (
                                    <NewsletterChip
                                      key={`nl:${n.id}`}
                                      item={e.item}
                                      type={n.typeId ? nlTypes.get(n.typeId) : undefined}
                                      onClick={() => navigate(`/newsletters?date=${n.date}`)}
                                      className="mb-1"
                                    />
                                  );
                                }
                                const a = e.a;
                                const m = matchById.get(a.matchId)!;
                                return (
                                  <DraggableBox
                                    key={a.id}
                                    id={`a:${a.id}`}
                                    data={{ kind: 'assignment', assignmentId: a.id, matchId: a.matchId, staffId: a.staffId }}
                                    disabled={!canAssign}
                                    className="mb-1"
                                  >
                                    <MatchChip
                                      match={m}
                                      competition={comps.get(m.competitionId)}
                                      dashed={a.status === 'draft'}
                                      compact
                                      onClick={() => setOpenMatch(m.id)}
                                      className={cn(a.hasConflict && 'ring-1 ring-danger')}
                                      right={
                                        a.status === 'draft' ? (
                                          <span className="text-[9px] font-semibold text-warning">NHÁP</span>
                                        ) : a.hasConflict ? (
                                          <ConflictBadge level="error" issues={a.conflictDetails ?? []} compact />
                                        ) : null
                                      }
                                    />
                                  </DraggableBox>
                                );
                              })}
                            </Cell>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap gap-3 border-t border-border p-2 text-[11px] text-fg-muted">
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-success-soft" /> Rảnh
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-warning-soft" /> Cảnh báo
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-danger-soft" /> Xung đột
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded border-l-4 border-sky-600 bg-sky-50" /> Bản tin
                </span>
                <span>Viền nét đứt = bản nháp</span>
              </div>
            </Card>
          </div>
          <DragOverlay dropAnimation={null}>
            {drag && matchById.get(drag.matchId) ? (
              <div className="w-44 rotate-2 opacity-90">
                <MatchChip match={matchById.get(drag.matchId)!} competition={comps.get(matchById.get(drag.matchId)!.competitionId)} />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <AssignMatchModal matchId={openMatch} onClose={() => setOpenMatch(null)} />
      <SuggestModal open={!!suggestFor} targets={suggestFor ?? []} onClose={() => setSuggestFor(null)} />
      {ov.dialog}
    </div>
  );
}

type CellItem = { kind: 'match'; a: Assignment; t: string } | { kind: 'nl'; item: BoardNewsletterItem; t: string };

/** Matches and newsletters of one cell in one list, sorted by time. */
function cellItems(assignments: Assignment[], newsletters: BoardNewsletterItem[], matchById: Map<ID, Match>): CellItem[] {
  const items: CellItem[] = [
    ...assignments.map((a) => ({ kind: 'match' as const, a, t: new Date(matchById.get(a.matchId)!.startAt).toISOString() })),
    ...newsletters.map((item) => ({ kind: 'nl' as const, item, t: new Date(item.at).toISOString() })),
  ];
  return items.sort((x, y) => x.t.localeCompare(y.t));
}

function DraggableBox({ id, data, disabled, className, children }: { id: string; data: DragData; disabled?: boolean; className?: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, data, disabled });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className={cn(!disabled && 'cursor-grab touch-none', isDragging && 'opacity-30', className)}>
      {children}
    </div>
  );
}

function Cell({ id, tint, children }: { id: string; tint: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <td ref={setNodeRef} className={cn('h-16 border-b border-l border-border p-1 align-top', !tint && 'bg-surface', isOver && 'ring-2 ring-inset ring-primary')}>
      {children}
    </td>
  );
}

function UnassignedPanel({ active, children }: { active: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'unassigned' });
  return (
    <div ref={setNodeRef} className={cn('w-full shrink-0 rounded-lg border border-border bg-surface shadow-sm lg:w-72', active && 'border-primary', isOver && 'ring-2 ring-primary')}>
      {children}
    </div>
  );
}

function DiffView({
  added,
  removed,
  matchById,
  comps,
}: {
  added: Assignment[];
  removed: Assignment[];
  matchById: Map<ID, Match>;
  comps: Map<ID, Competition>;
}) {
  const row = (a: Assignment, sign: '+' | '−') => {
    const m = matchById.get(a.matchId);
    return (
      <div key={a.id} className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 last:border-0">
        <span className={cn('w-4 font-bold', sign === '+' ? 'text-success' : 'text-danger')}>{sign}</span>
        <StaffAvatar staffId={a.staffId} showName className="w-28" />
        {m && <CompetitionBadge competition={comps.get(m.competitionId)} />}
        <span className="text-xs tabular-nums text-fg-muted">{m && formatVN(m.startAt, 'EEEEEE dd/MM HH:mm')}</span>
        {m && <MatchTitle match={m} className="text-sm" />}
        {m && <MatchAdMarks match={m} />}
        {a.overrideReason && <Badge variant="danger">Ghi đè: {a.overrideReason}</Badge>}
        {sign === '−' && <Badge variant="outline">{a.status === 'reassigned' ? 'Đổi người' : 'Gỡ'}</Badge>}
      </div>
    );
  };
  const sortFn = (x: Assignment, y: Assignment) => (matchById.get(x.matchId)?.startAt ?? '').localeCompare(matchById.get(y.matchId)?.startAt ?? '');
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader title={`Thêm mới so với lịch đã công bố (${added.length})`} />
        {added.length ? [...added].sort(sortFn).map((a) => row(a, '+')) : <p className="p-4 text-sm text-fg-muted">Không có.</p>}
      </Card>
      <Card>
        <CardHeader title={`Bị gỡ / đổi người (${removed.length})`} />
        {removed.length ? [...removed].sort(sortFn).map((a) => row(a, '−')) : <p className="p-4 text-sm text-fg-muted">Không có.</p>}
      </Card>
    </div>
  );
}
