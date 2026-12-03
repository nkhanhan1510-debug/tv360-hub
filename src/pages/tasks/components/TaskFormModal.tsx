import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button, Checkbox, Field, Input, Modal, Select, Textarea, useConfirm, useToast } from '@/components/ui';
import { db, useCollection, useLookup } from '@/data';
import { formatVN } from '@/lib/time';
import type { ChecklistItem, ID, Task, TaskPriority, TaskStatus } from '@/types';
import { TASK_PRIORITY_LABEL, TASK_STATUS_LABEL } from '@/types';
import { MatchPicker } from './MatchPicker';
import { computeDeadline, deadlineRuleLabel, isTaskOverdue, primaryAssigneeId, priorityFromMatch, TASK_PRIORITY_ORDER, TASK_STATUS_ORDER } from '../taskActions';
import { inputToIso, isoToInput, newId, useOwnPerms } from '../utils';

interface FormState {
  title: string;
  matchId: ID | null;
  competitionId: ID | null;
  taskTypeId: ID | null;
  assigneeId: ID | null;
  deadline: string; // datetime-local value
  priority: TaskPriority;
  status: TaskStatus;
  note: string;
  assetUrl: string;
  checklist: ChecklistItem[];
}

const empty = (me: ID | null): FormState => ({
  title: '',
  matchId: null,
  competitionId: null,
  taskTypeId: null,
  assigneeId: me,
  deadline: '',
  priority: 'normal',
  status: 'todo',
  note: '',
  assetUrl: '',
  checklist: [],
});

export function TaskFormModal({
  open,
  onClose,
  task,
  defaults,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** existing task to edit, or null to create */
  task: Task | null;
  /** prefill for create */
  defaults?: Partial<Pick<Task, 'matchId' | 'taskTypeId' | 'assigneeId' | 'status'>>;
  /** called after save with (saved, previousStatus) */
  onSaved?: (t: Task, prevStatus: TaskStatus | null) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const perms = useOwnPerms();
  const staff = useCollection('staff');
  const taskTypes = useCollection('taskTypes');
  const competitions = useCollection('competitions');
  const matches = useLookup('matches');
  const [f, setF] = useState<FormState>(() => empty(perms.me));
  const [deadlineTouched, setDeadlineTouched] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const readOnly = !!task && !perms.canEditOwned(task.assigneeId);
  // producers may only create/hold tasks assigned to themselves
  const assigneeLocked = !perms.isManager;

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setNewItem('');
    if (task) {
      setF({
        title: task.title,
        matchId: task.matchId ?? null,
        competitionId: task.competitionId ?? null,
        taskTypeId: task.taskTypeId ?? null,
        assigneeId: task.assigneeId ?? null,
        deadline: isoToInput(task.deadlineAt),
        priority: task.priority,
        status: task.status,
        note: task.note ?? '',
        assetUrl: task.assetUrl ?? '',
        checklist: task.checklist ?? [],
      });
      setDeadlineTouched(true);
    } else {
      const base = empty(perms.me);
      const match = defaults?.matchId ? db.get('matches', defaults.matchId) : undefined;
      const type = defaults?.taskTypeId ? db.get('taskTypes', defaults.taskTypeId) : undefined;
      const assignee = assigneeLocked ? perms.me : (defaults?.assigneeId ?? (match ? primaryAssigneeId(match.id) : null) ?? perms.me);
      setF({
        ...base,
        matchId: match?.id ?? null,
        competitionId: match?.competitionId ?? null,
        taskTypeId: type?.id ?? null,
        title: type?.name ?? '',
        assigneeId: assignee,
        deadline: isoToInput(computeDeadline(match, type)),
        priority: match ? priorityFromMatch(match.priority) : 'normal',
        status: defaults?.status ?? 'todo',
      });
      setDeadlineTouched(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id]);

  const match = f.matchId ? matches.get(f.matchId) : undefined;
  const type = f.taskTypeId ? taskTypes.find((t) => t.id === f.taskTypeId) : undefined;
  const autoDeadline = computeDeadline(match, type);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const onMatchChange = (id: ID | null) => {
    const m = id ? db.get('matches', id) : undefined;
    setF((s) => {
      const next = { ...s, matchId: id, competitionId: m?.competitionId ?? s.competitionId };
      if (m && !assigneeLocked && !task) next.assigneeId = primaryAssigneeId(m.id) ?? s.assigneeId;
      if (m && !task) next.priority = priorityFromMatch(m.priority);
      if (!deadlineTouched) next.deadline = isoToInput(computeDeadline(m, type));
      return next;
    });
  };

  const onTypeChange = (id: string) => {
    const t = taskTypes.find((x) => x.id === id);
    setF((s) => {
      const prevType = taskTypes.find((x) => x.id === s.taskTypeId);
      const next = { ...s, taskTypeId: id || null };
      if (t && (!s.title.trim() || s.title === prevType?.name)) next.title = t.name;
      if (!deadlineTouched) next.deadline = isoToInput(computeDeadline(match, t));
      return next;
    });
  };

  const typeOptions = useMemo(
    () =>
      [...taskTypes]
        .filter((t) => t.isActive || t.id === f.taskTypeId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((t) => ({ value: t.id, label: t.name + (t.isActive ? '' : ' (ngừng dùng)') })),
    [taskTypes, f.taskTypeId],
  );
  const staffOptions = useMemo(
    () =>
      staff
        .filter((s) => s.status !== 'left' || s.id === f.assigneeId)
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'))
        .map((s) => ({ value: s.id, label: s.displayName + (s.status === 'active' ? '' : ' (nghỉ)') })),
    [staff, f.assigneeId],
  );
  const compOptions = useMemo(
    () =>
      [...competitions]
        .filter((c) => c.isActive || c.id === f.competitionId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((c) => ({ value: c.id, label: c.name })),
    [competitions, f.competitionId],
  );

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!f.title.trim()) errs.title = 'Nhập tiêu đề đầu việc';
    if (f.deadline && !inputToIso(f.deadline)) errs.deadline = 'Thời hạn không hợp lệ';
    if (f.assetUrl && !/^https?:\/\//i.test(f.assetUrl.trim())) errs.assetUrl = 'Link phải bắt đầu bằng http:// hoặc https://';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    if (match && (match.status === 'cancelled' || match.status === 'postponed') && !task) {
      const ok = await confirm({ title: 'Trận đã hoãn/hủy', message: 'Trận này đang ở trạng thái hoãn hoặc hủy. Vẫn tạo đầu việc?' });
      if (!ok) return;
    }

    const payload = {
      title: f.title.trim(),
      matchId: f.matchId,
      competitionId: match?.competitionId ?? f.competitionId,
      taskTypeId: f.taskTypeId,
      assigneeId: assigneeLocked && !task ? perms.me : f.assigneeId,
      deadlineAt: inputToIso(f.deadline),
      priority: f.priority,
      status: f.status,
      note: f.note.trim(),
      assetUrl: f.assetUrl.trim(),
      checklist: f.checklist.filter((c) => c.text.trim()),
    };
    let saved: Task | undefined;
    const prev = task?.status ?? null;
    if (task) {
      saved = db.update('tasks', task.id, payload);
      toast.success('Đã lưu đầu việc');
    } else {
      saved = db.insert('tasks', payload);
      toast.success('Đã tạo đầu việc');
    }
    if (saved) onSaved?.(saved, prev);
    onClose();
  };

  const remove = async () => {
    if (!task) return;
    const ok = await confirm({ title: 'Xóa đầu việc?', message: `"${task.title}" sẽ bị xóa vĩnh viễn.`, danger: true, confirmText: 'Xóa' });
    if (!ok) return;
    db.remove('tasks', task.id);
    toast.success('Đã xóa đầu việc');
    onClose();
  };

  const doneCount = f.checklist.filter((c) => c.done).length;
  const overdue = task && isTaskOverdue({ status: f.status, deadlineAt: inputToIso(f.deadline) });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={task ? (readOnly ? 'Chi tiết đầu việc' : 'Sửa đầu việc') : 'Tạo đầu việc'}
      description={task ? `Tạo lúc ${formatVN(task.createdAt)} · cập nhật ${formatVN(task.updatedAt)}` : undefined}
      footer={
        <>
          {task && perms.canEditOwned(task.assigneeId) && (
            <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 size={14} />} onClick={remove}>
              Xóa
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {readOnly ? 'Đóng' : 'Hủy'}
          </Button>
          {!readOnly && <Button onClick={save}>{task ? 'Lưu thay đổi' : 'Tạo đầu việc'}</Button>}
        </>
      }
    >
      {readOnly && (
        <div className="mb-3 rounded-md border border-border bg-bg-muted px-3 py-2 text-xs text-fg-muted">
          Bạn chỉ có quyền xem đầu việc này (chỉ người phụ trách hoặc Manager được sửa).
        </div>
      )}
      <fieldset disabled={readOnly} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <MatchPicker value={f.matchId} onChange={onMatchChange} disabled={readOnly} className="sm:col-span-2" />
        <Select
          label="Giải đấu"
          value={f.competitionId ?? ''}
          onChange={(e) => set('competitionId', e.target.value || null)}
          options={compOptions}
          placeholder="— Chọn giải —"
          disabled={!!match}
          hint={match ? 'Tự lấy theo trận' : undefined}
        />
        <Select
          label="Loại đầu việc"
          value={f.taskTypeId ?? ''}
          onChange={(e) => onTypeChange(e.target.value)}
          options={typeOptions}
          placeholder="— Chọn loại —"
          hint={type ? `Hạn mặc định: ${deadlineRuleLabel(type)}` : undefined}
        />
        <Input
          label="Tiêu đề"
          required
          wrapperClassName="sm:col-span-2"
          value={f.title}
          error={errors.title}
          onChange={(e) => set('title', e.target.value)}
          placeholder="VD: Poster trước trận"
        />
        <Select
          label="Người phụ trách"
          value={f.assigneeId ?? ''}
          onChange={(e) => set('assigneeId', e.target.value || null)}
          options={staffOptions}
          placeholder="— Chưa giao —"
          disabled={assigneeLocked}
          hint={assigneeLocked ? 'Producer chỉ tạo/giữ đầu việc của chính mình' : match ? 'Mặc định = người trực chính của trận' : undefined}
        />
        <Field
          label="Thời hạn (deadline)"
          error={errors.deadline}
          hint={
            overdue ? (
              <span className="font-semibold text-danger">Đã quá hạn</span>
            ) : autoDeadline ? (
              `Tự tính: ${formatVN(autoDeadline)}`
            ) : undefined
          }
        >
          <div className="flex gap-1">
            <input
              type="datetime-local"
              className="field"
              value={f.deadline}
              onChange={(e) => {
                set('deadline', e.target.value);
                setDeadlineTouched(true);
              }}
            />
            {autoDeadline && (
              <Button
                variant="outline"
                size="icon"
                title="Tính lại theo loại đầu việc"
                onClick={() => {
                  set('deadline', isoToInput(autoDeadline));
                  setDeadlineTouched(false);
                }}
              >
                <RefreshCw size={14} />
              </Button>
            )}
          </div>
        </Field>
        <Select
          label="Ưu tiên"
          value={f.priority}
          onChange={(e) => set('priority', e.target.value as TaskPriority)}
          options={TASK_PRIORITY_ORDER.map((p) => ({ value: p, label: TASK_PRIORITY_LABEL[p] }))}
        />
        <Select
          label="Trạng thái"
          value={f.status}
          onChange={(e) => set('status', e.target.value as TaskStatus)}
          options={TASK_STATUS_ORDER.map((s) => ({ value: s, label: TASK_STATUS_LABEL[s] }))}
        />
        <Field label="Link sản phẩm (Drive)" error={errors.assetUrl} className="sm:col-span-2">
          <div className="flex gap-1">
            <input className="field" value={f.assetUrl} onChange={(e) => set('assetUrl', e.target.value)} placeholder="https://drive.google.com/…" />
            {/^https?:\/\//i.test(f.assetUrl) && (
              <a href={f.assetUrl} target="_blank" rel="noreferrer" className="focus-ring inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border hover:bg-bg-muted" title="Mở link">
                <ExternalLink size={14} />
              </a>
            )}
          </div>
        </Field>
        <Textarea label="Ghi chú" wrapperClassName="sm:col-span-2" value={f.note} onChange={(e) => set('note', e.target.value)} rows={2} />

        <div className="sm:col-span-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium">Checklist</span>
            {f.checklist.length > 0 && (
              <span className="text-xs text-fg-muted">
                {doneCount}/{f.checklist.length} hoàn thành
              </span>
            )}
          </div>
          <div className="space-y-1">
            {f.checklist.map((c) => (
              <div key={c.id} className="flex items-center gap-2">
                <Checkbox
                  checked={c.done}
                  onChange={(e) => set('checklist', f.checklist.map((x) => (x.id === c.id ? { ...x, done: e.target.checked } : x)))}
                />
                <input
                  className="field h-8 flex-1"
                  value={c.text}
                  onChange={(e) => set('checklist', f.checklist.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)))}
                />
                <Button variant="ghost" size="xs" aria-label="Xóa mục" onClick={() => set('checklist', f.checklist.filter((x) => x.id !== c.id))}>
                  <Trash2 size={13} />
                </Button>
              </div>
            ))}
            {!readOnly && (
              <div className="flex items-center gap-2">
                <input
                  className="field h-8 flex-1"
                  value={newItem}
                  placeholder="Thêm mục checklist… (Enter)"
                  onChange={(e) => setNewItem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newItem.trim()) {
                      e.preventDefault();
                      set('checklist', [...f.checklist, { id: newId(), text: newItem.trim(), done: false }]);
                      setNewItem('');
                    }
                  }}
                />
                <Button
                  variant="outline"
                  size="xs"
                  icon={<Plus size={13} />}
                  disabled={!newItem.trim()}
                  onClick={() => {
                    set('checklist', [...f.checklist, { id: newId(), text: newItem.trim(), done: false }]);
                    setNewItem('');
                  }}
                >
                  Thêm
                </Button>
              </div>
            )}
          </div>
        </div>
      </fieldset>
    </Modal>
  );
}
