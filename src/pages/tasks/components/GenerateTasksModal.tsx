import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Checkbox, Modal, Select, useToast } from '@/components/ui';
import { db, useCollection, useLookup } from '@/data';
import { formatVN } from '@/lib/time';
import type { ID } from '@/types';
import { MatchPicker } from './MatchPicker';
import { computeDeadline, deadlineRuleLabel, generateTasksForMatch, primaryAssigneeId, templateTypesForMatch } from '../taskActions';

/** Bulk-generate tasks for a match from its competition's task templates (or any task type). */
export function GenerateTasksModal({ open, onClose, initialMatchId }: { open: boolean; onClose: () => void; initialMatchId?: ID | null }) {
  const toast = useToast();
  const taskTypes = useCollection('taskTypes');
  const allTasks = useCollection('tasks');
  const staff = useCollection('staff');
  const comps = useLookup('competitions');
  const [matchId, setMatchId] = useState<ID | null>(null);
  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [assigneeId, setAssigneeId] = useState<ID | ''>('');
  const [showAll, setShowAll] = useState(false);

  const match = matchId ? db.get('matches', matchId) : undefined;
  const templates = useMemo(() => (match ? templateTypesForMatch(match) : []), [match]);
  const existingTypes = useMemo(() => new Set(allTasks.filter((t) => t.matchId === matchId).map((t) => t.taskTypeId)), [allTasks, matchId]);

  const pickMatch = (id: ID | null) => {
    setMatchId(id);
    const m = id ? db.get('matches', id) : undefined;
    const tpl = m ? templateTypesForMatch(m) : [];
    const existing = new Set(db.list('tasks').filter((t) => t.matchId === id).map((t) => t.taskTypeId));
    setSelected(new Set(tpl.filter((t) => t.isDefaultSelected && !existing.has(t.taskTypeId)).map((t) => t.taskTypeId)));
    setAssigneeId((id && primaryAssigneeId(id)) || '');
    setShowAll(tpl.length === 0);
  };

  useEffect(() => {
    if (open) pickMatch(initialMatchId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMatchId]);

  const tplIds = new Set(templates.map((t) => t.taskTypeId));
  const rows = useMemo(() => {
    const active = [...taskTypes].filter((t) => t.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
    const fromTpl = templates.map((t) => taskTypes.find((x) => x.id === t.taskTypeId)).filter((x): x is NonNullable<typeof x> => !!x);
    return showAll ? [...fromTpl, ...active.filter((t) => !tplIds.has(t.id))] : fromTpl;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskTypes, templates, showAll]);

  const toggle = (id: ID, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const run = () => {
    if (!matchId) return;
    const created = generateTasksForMatch(matchId, [...selected], { assigneeId: assigneeId || null });
    if (created.length) toast.success(`Đã tạo ${created.length} đầu việc`, match?.title);
    else toast.info('Không có đầu việc mới', 'Các loại đã chọn đã tồn tại cho trận này');
    onClose();
  };

  const comp = match ? comps.get(match.competitionId) : undefined;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Sinh đầu việc từ mẫu của giải"
      description="Chọn trận, hệ thống đề xuất các đầu việc theo task template của giải. Deadline tự tính theo loại đầu việc."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={run} disabled={!matchId || selected.size === 0}>
            Tạo {selected.size || ''} đầu việc
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <MatchPicker value={matchId} onChange={pickMatch} allowEmpty={false} />
        {match && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Giao cho"
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                placeholder="— Chưa giao —"
                options={staff.filter((s) => s.status === 'active').map((s) => ({ value: s.id, label: s.displayName }))}
                hint="Mặc định = người trực chính của trận"
              />
              <div className="text-xs text-fg-muted sm:pt-6">
                Giải: <b className="text-fg">{comp?.name ?? '—'}</b> · Bắt đầu {formatVN(match.startAt)}
              </div>
            </div>
            {templates.length === 0 && (
              <div className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs">
                Giải này chưa có task template.{' '}
                {comp && (
                  <Link to={`/competitions/${comp.id}`} className="font-medium text-primary underline" onClick={onClose}>
                    Cấu hình mẫu đầu việc
                  </Link>
                )}{' '}
                — hoặc chọn thủ công từ danh sách loại đầu việc bên dưới.
              </div>
            )}
            <div className="divide-y divide-border rounded-lg border border-border">
              {rows.map((t) => {
                const exists = existingTypes.has(t.id);
                const dl = computeDeadline(match, t);
                return (
                  <div key={t.id} className="flex items-center gap-3 px-3 py-2">
                    <Checkbox checked={selected.has(t.id)} onChange={(e) => toggle(t.id, e.target.checked)} />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">
                        {t.name}
                        {tplIds.has(t.id) && <span className="ml-2 text-[10px] font-normal text-primary">mẫu của giải</span>}
                      </div>
                      <div className="text-xs text-fg-muted">
                        {deadlineRuleLabel(t)} → {formatVN(dl)}
                      </div>
                    </div>
                    {exists && <span className="text-xs text-warning">Đã có (sẽ bỏ qua)</span>}
                  </div>
                );
              })}
              {rows.length === 0 && <div className="px-3 py-4 text-center text-sm text-fg-muted">Không có loại đầu việc</div>}
            </div>
            {templates.length > 0 && (
              <Checkbox checked={showAll} onChange={(e) => setShowAll(e.target.checked)} label="Hiện cả các loại đầu việc khác ngoài mẫu" />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
