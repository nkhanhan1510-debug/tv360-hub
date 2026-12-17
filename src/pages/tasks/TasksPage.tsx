import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { ArrowDown, ArrowUp, Download, KanbanSquare, LayoutList, ListTree, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Input,
  Menu,
  PageHeader,
  Select,
  Switch,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  Tabs,
  useConfirm,
  useToast,
} from '@/components/ui';
import { CompetitionBadge, FilterBar, SearchInput, StaffAvatar, StatusBadge, normalizeVN } from '@/components/shared';
import { db, useCollection, useLookup } from '@/data';
import { exportCSV, exportXLSX } from '@/lib/csv';
import { formatVN, localDateStr } from '@/lib/time';
import { cn } from '@/lib/cn';
import type { ID, Task, TaskStatus } from '@/types';
import { TASK_PRIORITY_LABEL, TASK_STATUS_LABEL } from '@/types';
import { TaskCard, DeadlineText } from './components/TaskCard';
import { TaskFormModal } from './components/TaskFormModal';
import { GenerateTasksModal } from './components/GenerateTasksModal';
import { SuggestPublishingModal } from './components/SuggestPublishingModal';
import { MatchPicker } from './components/MatchPicker';
import { TASK_STATUS_ORDER, isTaskOverdue } from './taskActions';
import { useOwnPerms } from './utils';
import { MatchTitle } from '@/features/teamLogos';

type View = 'kanban' | 'list' | 'match';

const STATUS_OPTIONS = TASK_STATUS_ORDER.map((s) => ({ value: s, label: TASK_STATUS_LABEL[s] }));

export default function TasksPage() {
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const perms = useOwnPerms();
  const tasks = useCollection('tasks');
  const matches = useLookup('matches');
  const types = useLookup('taskTypes');
  const typeList = useCollection('taskTypes');
  const competitions = useCollection('competitions');
  const staff = useCollection('staff');
  const staffMap = useLookup('staff');
  const compMap = useLookup('competitions');

  // ---------- URL-backed filters ----------
  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setSp(next, { replace: true });
  };
  const view = (sp.get('view') as View) || 'kanban';
  const assigneeParam = sp.get('assignee'); // 'me' | 'all' | 'none' | staffId | null
  const assigneeFilter: string = assigneeParam ?? (!perms.isManager && perms.me ? 'me' : 'all');
  const mine = assigneeFilter === 'me';
  const assigneeId = mine ? perms.me : assigneeFilter === 'all' || assigneeFilter === 'none' ? null : assigneeFilter;
  const competition = sp.get('competition') ?? '';
  const matchId = sp.get('match') ?? sp.get('matchId') ?? '';
  const type = sp.get('type') ?? '';
  const status = sp.get('status') ?? '';
  const overdueOnly = sp.get('filter') === 'overdue';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const q = sp.get('q') ?? '';
  const editId = sp.get('id');

  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [creating, setCreating] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genMatchId, setGenMatchId] = useState<ID | null>(null);
  const [suggestTask, setSuggestTask] = useState<Task | null>(null);

  const editTask = editId ? (tasks.find((t) => t.id === editId) ?? null) : null;

  const filtered = useMemo(() => {
    const nq = normalizeVN(q.trim());
    return tasks
      .filter((t) => (assigneeFilter === 'none' ? !t.assigneeId : !assigneeId || t.assigneeId === assigneeId))
      .filter((t) => !competition || (t.competitionId ?? matches.get(t.matchId ?? '')?.competitionId) === competition)
      .filter((t) => !matchId || t.matchId === matchId)
      .filter((t) => !type || t.taskTypeId === type)
      .filter((t) => !status || t.status === status)
      .filter((t) => !overdueOnly || isTaskOverdue(t))
      .filter((t) => {
        if (!from && !to) return true;
        if (!t.deadlineAt) return false;
        const d = localDateStr(t.deadlineAt);
        return (!from || d >= from) && (!to || d <= to);
      })
      .filter((t) => {
        if (!nq) return true;
        const m = t.matchId ? matches.get(t.matchId) : undefined;
        const hay = [t.title, t.note, m?.title, staffMap.get(t.assigneeId ?? '')?.displayName, types.get(t.taskTypeId ?? '')?.name].join(' ');
        return normalizeVN(hay).includes(nq);
      })
      .sort((a, b) => {
        const da = a.deadlineAt ? new Date(a.deadlineAt).getTime() : Infinity;
        const dbb = b.deadlineAt ? new Date(b.deadlineAt).getTime() : Infinity;
        if (da === dbb) return 0;
        return sortAsc ? (da < dbb ? -1 : 1) : da < dbb ? 1 : -1;
      });
  }, [tasks, assigneeFilter, assigneeId, competition, matchId, type, status, overdueOnly, from, to, q, matches, staffMap, types, sortAsc]);

  const overdueCount = filtered.filter((t) => isTaskOverdue(t)).length;
  const visibleSelected = filtered.filter((t) => selected.has(t.id));
  const hasFilters = !!(competition || matchId || type || status || overdueOnly || from || to || q || assigneeParam);

  // ---------- actions ----------
  const canEdit = (t: Task) => perms.canEditOwned(t.assigneeId);

  const changeStatus = (t: Task, s: TaskStatus) => {
    if (t.status === s) return;
    if (!canEdit(t)) {
      toast.error('Không có quyền', 'Bạn chỉ sửa được đầu việc được giao cho mình');
      return;
    }
    const saved = db.update('tasks', t.id, { status: s }, { action: 'status' });
    toast.success(`Đã chuyển sang "${TASK_STATUS_LABEL[s]}"`, t.title);
    if (s === 'done' && saved) setSuggestTask(saved);
  };

  const onSaved = (t: Task, prev: TaskStatus | null) => {
    if (t.status === 'done' && prev !== 'done') setSuggestTask(t);
  };

  const removeOne = async (t: Task) => {
    const ok = await confirm({ title: 'Xóa đầu việc?', message: `"${t.title}" sẽ bị xóa vĩnh viễn.`, danger: true, confirmText: 'Xóa' });
    if (!ok) return;
    db.remove('tasks', t.id);
    toast.success('Đã xóa đầu việc');
  };

  const bulkIds = () => {
    const ids = visibleSelected.filter(canEdit).map((t) => t.id);
    if (!ids.length) toast.warning('Không có đầu việc nào bạn được phép sửa');
    return ids;
  };
  const bulkStatus = (s: TaskStatus) => {
    const ids = bulkIds();
    if (!ids.length) return;
    db.updateMany('tasks', ids, { status: s }, { action: 'bulk_status' });
    toast.success(`Đã cập nhật ${ids.length} đầu việc → ${TASK_STATUS_LABEL[s]}`);
    setSelected(new Set());
  };
  const bulkAssign = (sid: string) => {
    const ids = bulkIds();
    if (!ids.length) return;
    db.updateMany('tasks', ids, { assigneeId: sid || null }, { action: 'bulk_assign' });
    toast.success(`Đã giao lại ${ids.length} đầu việc`, sid ? staffMap.get(sid)?.displayName : 'Bỏ giao');
    setSelected(new Set());
  };
  const bulkDelete = async () => {
    const ids = bulkIds();
    if (!ids.length) return;
    const ok = await confirm({ title: `Xóa ${ids.length} đầu việc?`, message: 'Thao tác không thể hoàn tác.', danger: true, confirmText: 'Xóa' });
    if (!ok) return;
    db.removeMany('tasks', ids);
    toast.success(`Đã xóa ${ids.length} đầu việc`);
    setSelected(new Set());
  };

  const toggleSel = (id: ID, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const toggleMany = (ids: ID[], on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
      return n;
    });

  const exportRows = () =>
    filtered.map((t) => {
      const m = t.matchId ? matches.get(t.matchId) : undefined;
      return {
        'Tiêu đề': t.title,
        'Trận': m?.title ?? '',
        'Giờ trận': m ? formatVN(m.startAt) : '',
        'Giải': compMap.get(t.competitionId ?? m?.competitionId ?? '')?.name ?? '',
        'Loại': types.get(t.taskTypeId ?? '')?.name ?? '',
        'Người phụ trách': staffMap.get(t.assigneeId ?? '')?.displayName ?? '',
        'Hạn': t.deadlineAt ? formatVN(t.deadlineAt) : '',
        'Ưu tiên': TASK_PRIORITY_LABEL[t.priority],
        'Trạng thái': TASK_STATUS_LABEL[t.status],
        'Quá hạn': isTaskOverdue(t) ? 'Có' : '',
        'Checklist': t.checklist?.length ? `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : '',
        'Link sản phẩm': t.assetUrl ?? '',
        'Ghi chú': t.note ?? '',
      };
    });
  const fileName = `dau-viec_${localDateStr(new Date())}`;

  // ---------- drag & drop ----------
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragId, setDragId] = useState<ID | null>(null);
  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null);
    const t = tasks.find((x) => x.id === e.active.id);
    const s = e.over?.id as TaskStatus | undefined;
    if (t && s) changeStatus(t, s);
  };

  const openEdit = (t: Task) => setParam({ id: t.id });
  const closeEdit = () => setParam({ id: null });
  const openGenerate = (mid: ID | null) => {
    setGenMatchId(mid);
    setGenerating(true);
  };

  const competitionOptions = [...competitions].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.id, label: c.name }));
  const staffOptions = staff
    .filter((s) => s.status !== 'left')
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'))
    .map((s) => ({ value: s.id, label: s.displayName }));
  const typeOptions = [...typeList].sort((a, b) => a.sortOrder - b.sortOrder).map((t) => ({ value: t.id, label: t.name }));

  // ---------- render helpers ----------
  const quickStatus = (t: Task) => (
    <select
      value={t.status}
      disabled={!canEdit(t)}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => changeStatus(t, e.target.value as TaskStatus)}
      className="field h-8 w-auto py-0 text-xs"
      aria-label="Đổi trạng thái"
    >
      {STATUS_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  const taskTable = (list: Task[], showMatch = true) => (
    <Table>
      <THead>
        <TR>
          <TH className="w-8">
            <Checkbox
              checked={list.length > 0 && list.every((t) => selected.has(t.id))}
              onChange={(e) => toggleMany(list.map((t) => t.id), e.target.checked)}
              aria-label="Chọn tất cả"
            />
          </TH>
          <TH>Đầu việc</TH>
          {showMatch && <TH>Trận</TH>}
          <TH>Người phụ trách</TH>
          <TH>
            <button className="inline-flex items-center gap-1 hover:text-fg" onClick={() => setSortAsc((v) => !v)} title="Sắp xếp theo hạn">
              Hạn {sortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
            </button>
          </TH>
          <TH>Ưu tiên</TH>
          <TH>Trạng thái</TH>
          <TH />
        </TR>
      </THead>
      <TBody>
        {list.map((t) => {
          const m = t.matchId ? matches.get(t.matchId) : undefined;
          const overdue = isTaskOverdue(t);
          return (
            <TR key={t.id} selected={selected.has(t.id)} className={cn(overdue && 'bg-danger-soft/40')}>
              <TD>
                <Checkbox checked={selected.has(t.id)} onChange={(e) => toggleSel(t.id, e.target.checked)} />
              </TD>
              <TD>
                <button className={cn('text-left font-medium hover:text-primary', overdue && 'text-danger')} onClick={() => openEdit(t)}>
                  <span
                    className="mr-1.5 inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: types.get(t.taskTypeId ?? '')?.color ?? '#94a3b8' }}
                  />
                  {t.title}
                </button>
                {t.checklist?.length > 0 && (
                  <span className="ml-2 text-xs text-fg-muted">
                    {t.checklist.filter((c) => c.done).length}/{t.checklist.length}
                  </span>
                )}
              </TD>
              {showMatch && (
                <TD className="max-w-[260px]">
                  {m ? (
                    <div className="flex items-center gap-1.5">
                      <CompetitionBadge competitionId={m.competitionId} />
                      <MatchTitle match={m} size="xs" className="text-xs" />
                    </div>
                  ) : (
                    <span className="text-xs text-fg-muted">—</span>
                  )}
                </TD>
              )}
              <TD>
                {t.assigneeId ? <StaffAvatar staffId={t.assigneeId} size="xs" showName /> : <span className="text-xs text-fg-muted">Chưa giao</span>}
              </TD>
              <TD>
                <DeadlineText task={t} />
              </TD>
              <TD>
                <StatusBadge kind="priority" status={t.priority} />
              </TD>
              <TD>{quickStatus(t)}</TD>
              <TD>
                <div className="flex justify-end gap-1">
                  <Button size="icon" variant="ghost" onClick={() => openEdit(t)} title="Sửa">
                    <Pencil size={14} />
                  </Button>
                  {canEdit(t) && (
                    <Button size="icon" variant="ghost" className="text-danger" onClick={() => removeOne(t)} title="Xóa">
                      <Trash2 size={14} />
                    </Button>
                  )}
                </div>
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );

  const byMatch = useMemo(() => {
    const groups = new Map<string, Task[]>();
    for (const t of filtered) {
      const k = t.matchId ?? '';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(t);
    }
    return [...groups.entries()].sort(([a], [b]) => {
      const ma = matches.get(a);
      const mb = matches.get(b);
      if (!ma) return 1;
      if (!mb) return -1;
      return ma.startAt.localeCompare(mb.startAt);
    });
  }, [filtered, matches]);

  let body: ReactNode;
  if (!filtered.length) {
    body = (
      <EmptyState
        title="Không có đầu việc"
        description={hasFilters ? 'Thử bỏ bớt bộ lọc.' : 'Tạo đầu việc mới hoặc sinh từ mẫu của giải.'}
        action={
          perms.canCreate ? (
            <Button icon={<Plus size={14} />} onClick={() => setCreating(true)}>
              Tạo đầu việc
            </Button>
          ) : undefined
        }
      />
    );
  } else if (view === 'kanban') {
    body = (
      <DndContext sensors={sensors} onDragStart={(e) => setDragId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
        <div className="scrollbar-thin flex gap-3 overflow-x-auto pb-2">
          {TASK_STATUS_ORDER.map((s) => {
            const list = filtered.filter((t) => t.status === s);
            return (
              <KanbanColumn key={s} status={s} count={list.length}>
                {list.map((t) => (
                  <DraggableTask key={t.id} id={t.id} disabled={!canEdit(t)}>
                    <TaskCard
                      task={t}
                      match={t.matchId ? matches.get(t.matchId) : undefined}
                      type={types.get(t.taskTypeId ?? '')}
                      onOpen={() => openEdit(t)}
                      dragging={dragId === t.id}
                    />
                  </DraggableTask>
                ))}
              </KanbanColumn>
            );
          })}
        </div>
      </DndContext>
    );
  } else if (view === 'list') {
    body = taskTable(filtered);
  } else {
    body = (
      <div className="space-y-5">
        {byMatch.map(([mid, list]) => {
          const m = matches.get(mid);
          const done = list.filter((t) => t.status === 'done' || t.status === 'skipped').length;
          const late = list.filter((t) => isTaskOverdue(t)).length;
          return (
            <div key={mid || 'none'}>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {m && <CompetitionBadge competitionId={m.competitionId} />}
                {m ? <MatchTitle match={m} className="font-semibold" /> : <span className="font-semibold">Không gắn trận</span>}
                {m && <span className="text-xs text-fg-muted">{formatVN(m.startAt)}</span>}
                <Badge variant={done === list.length ? 'success' : 'default'}>
                  {done}/{list.length} xong
                </Badge>
                {late > 0 && <Badge variant="danger">{late} quá hạn</Badge>}
                {m && perms.canCreate && (
                  <Button size="xs" variant="ghost" icon={<Sparkles size={12} />} onClick={() => openGenerate(m.id)}>
                    Sinh từ mẫu
                  </Button>
                )}
              </div>
              {taskTable(list, false)}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Đầu việc"
        description="Theo dõi đầu việc sản xuất nội dung cho từng trận"
        actions={
          <>
            <Menu
              trigger={
                <Button variant="outline" icon={<Download size={14} />}>
                  Xuất file
                </Button>
              }
              items={[
                { label: 'Xuất CSV', onClick: () => exportCSV(exportRows(), fileName) },
                { label: 'Xuất Excel (XLSX)', onClick: () => exportXLSX(exportRows(), fileName, 'Đầu việc') },
              ]}
            />
            {perms.canCreate && (
              <>
                <Button variant="outline" icon={<Sparkles size={14} />} onClick={() => openGenerate(matchId || null)}>
                  Tạo đầu việc từ mẫu
                </Button>
                <Button icon={<Plus size={14} />} onClick={() => setCreating(true)}>
                  Tạo đầu việc
                </Button>
              </>
            )}
          </>
        }
      >
        <Tabs
          variant="pills"
          value={view}
          onChange={(v) => setParam({ view: v === 'kanban' ? null : v })}
          items={[
            { value: 'kanban', label: 'Kanban', icon: <KanbanSquare size={14} /> },
            { value: 'list', label: 'Danh sách', icon: <LayoutList size={14} /> },
            { value: 'match', label: 'Theo trận', icon: <ListTree size={14} /> },
          ]}
        />
      </PageHeader>

      <FilterBar
        actions={
          hasFilters ? (
            <Button
              variant="ghost"
              size="sm"
              icon={<X size={14} />}
              onClick={() => setSp(view === 'kanban' ? new URLSearchParams() : new URLSearchParams({ view }), { replace: true })}
            >
              Xóa lọc
            </Button>
          ) : undefined
        }
      >
        <SearchInput value={q} onChange={(v) => setParam({ q: v })} placeholder="Tìm đầu việc, trận, người…" className="w-56" />
        {perms.me && <Switch checked={mine} onChange={(on) => setParam({ assignee: on ? 'me' : 'all' })} label="Của tôi" />}
        {!mine && (
          <Select
            value={assigneeFilter === 'all' ? '' : assigneeFilter}
            onChange={(e) => setParam({ assignee: e.target.value || 'all' })}
            placeholder="Tất cả người phụ trách"
            options={[{ value: 'none', label: '— Chưa giao —' }, ...staffOptions]}
            wrapperClassName="w-48"
          />
        )}
        <Select
          value={competition}
          onChange={(e) => setParam({ competition: e.target.value })}
          placeholder="Tất cả giải"
          options={competitionOptions}
          wrapperClassName="w-44"
        />
        <MatchPicker value={matchId || null} onChange={(id) => setParam({ match: id, matchId: null })} placeholder="Tất cả trận" className="w-60" />
        <Select value={type} onChange={(e) => setParam({ type: e.target.value })} placeholder="Tất cả loại" options={typeOptions} wrapperClassName="w-40" />
        <Select
          value={status}
          onChange={(e) => setParam({ status: e.target.value })}
          placeholder="Tất cả trạng thái"
          options={STATUS_OPTIONS}
          wrapperClassName="w-40"
        />
        <Input type="date" value={from} onChange={(e) => setParam({ from: e.target.value })} title="Hạn từ ngày" wrapperClassName="w-36" />
        <Input type="date" value={to} onChange={(e) => setParam({ to: e.target.value })} title="Hạn đến ngày" wrapperClassName="w-36" />
        <Checkbox checked={overdueOnly} onChange={(e) => setParam({ filter: e.target.checked ? 'overdue' : null })} label="Chỉ quá hạn" />
      </FilterBar>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
        <span>
          {filtered.length} đầu việc
          {overdueCount > 0 && <span className="ml-1 font-semibold text-danger">· {overdueCount} quá hạn</span>}
        </span>
        {view === 'kanban' && <span className="text-xs">· Kéo thẻ giữa các cột để đổi trạng thái</span>}
        {view === 'kanban' && filtered.length > 0 && (
          <Button size="xs" variant="ghost" onClick={() => setSelected(new Set(filtered.map((t) => t.id)))}>
            Chọn tất cả để thao tác hàng loạt
          </Button>
        )}
      </div>

      {visibleSelected.length > 0 && (
        <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary-soft px-3 py-2 text-sm">
          <b>Đã chọn {visibleSelected.length}</b>
          <select className="field h-8 w-auto py-0 text-xs" value="" onChange={(e) => e.target.value && bulkStatus(e.target.value as TaskStatus)}>
            <option value="">Đổi trạng thái…</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {perms.isManager && (
            <select
              className="field h-8 w-auto py-0 text-xs"
              value=""
              onChange={(e) => e.target.value && bulkAssign(e.target.value === '__none' ? '' : e.target.value)}
            >
              <option value="">Giao cho…</option>
              <option value="__none">— Bỏ giao —</option>
              {staffOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
          {perms.canCreate && (
            <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={bulkDelete}>
              Xóa
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Bỏ chọn
          </Button>
          {!perms.isManager && <span className="text-xs text-fg-muted">Chỉ áp dụng cho đầu việc của bạn</span>}
        </div>
      )}

      {body}

      <TaskFormModal open={creating} onClose={() => setCreating(false)} task={null} defaults={{ matchId: matchId || null }} onSaved={onSaved} />
      <TaskFormModal open={!!editTask} onClose={closeEdit} task={editTask} onSaved={onSaved} />
      <GenerateTasksModal open={generating} onClose={() => setGenerating(false)} initialMatchId={genMatchId} />
      <SuggestPublishingModal task={suggestTask} onClose={() => setSuggestTask(null)} />
    </div>
  );
}

function KanbanColumn({ status, count, children }: { status: TaskStatus; count: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex w-72 shrink-0 flex-col rounded-lg border border-border bg-bg-muted/60 p-2 transition-colors',
        isOver && 'border-primary bg-primary-soft/50',
      )}
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <StatusBadge kind="task" status={status} />
        <span className="text-xs text-fg-muted">{count}</span>
      </div>
      <div className="flex min-h-[80px] flex-col gap-2">{children}</div>
    </div>
  );
}

function DraggableTask({ id, disabled, children }: { id: ID; disabled?: boolean; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 50, position: 'relative' } : undefined}
      className={cn(isDragging && 'opacity-90')}
    >
      {children}
    </div>
  );
}
