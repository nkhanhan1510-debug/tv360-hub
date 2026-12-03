import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ListChecks, Plus, Trash2 } from 'lucide-react';
import { db, useCollection, useLookup } from '@/data';
import { Badge, Button, Card, CardHeader, EmptyState, Select, Switch, useConfirm, useToast } from '@/components/ui';
import { deadlineLabel } from '@/pages/admin/lib/usage';
import type { Competition, ID, TaskTemplate } from '@/types';

/** Task templates per competition (stageId = null → whole competition) or per stage of current season. */
export function TemplatesPanel({ competition, canEdit }: { competition: Competition; canEdit: boolean }) {
  const allTpl = useCollection('taskTemplates');
  const taskTypes = useCollection('taskTypes');
  const typeById = useLookup('taskTypes');
  const seasons = useCollection('seasons');
  const allStages = useCollection('stages');
  const toast = useToast();
  const confirm = useConfirm();

  const compSeasons = seasons.filter((s) => s.competitionId === competition.id).sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || b.startDate.localeCompare(a.startDate));
  const [seasonId, setSeasonId] = useState<ID>(compSeasons[0]?.id ?? '');
  const stages = useMemo(() => allStages.filter((s) => s.seasonId === seasonId).sort((a, b) => a.sortOrder - b.sortOrder), [allStages, seasonId]);
  const [scope, setScope] = useState<string>(''); // '' = whole competition
  const scopeStage = scope ? stages.find((s) => s.id === scope) : null;

  const tpls = useMemo(
    () => allTpl.filter((t) => t.competitionId === competition.id && (t.stageId ?? '') === scope).sort((a, b) => a.sortOrder - b.sortOrder),
    [allTpl, competition.id, scope],
  );
  const [addType, setAddType] = useState('');
  const available = taskTypes.filter((t) => t.isActive && !tpls.some((x) => x.taskTypeId === t.id)).sort((a, b) => a.sortOrder - b.sortOrder);

  const stageCounts = useMemo(() => {
    const m = new Map<string, number>();
    allTpl.forEach((t) => t.competitionId === competition.id && t.stageId && m.set(t.stageId, (m.get(t.stageId) ?? 0) + 1));
    return m;
  }, [allTpl, competition.id]);

  const add = () => {
    if (!addType) return;
    db.insert('taskTemplates', {
      competitionId: competition.id,
      stageId: scope || null,
      taskTypeId: addType,
      isDefaultSelected: true,
      sortOrder: tpls.reduce((m, t) => Math.max(m, t.sortOrder + 1), 0),
    });
    toast.success(`Đã thêm "${typeById.get(addType)?.name ?? ''}"`);
    setAddType('');
  };
  const move = (t: TaskTemplate, d: number) => {
    const ids = tpls.map((x) => x.id);
    const i = ids.indexOf(t.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    ids.forEach((id, k) => tpls.find((x) => x.id === id)!.sortOrder !== k && db.update('taskTemplates', id, { sortOrder: k }, { action: 'reorder' }));
  };
  const remove = async (t: TaskTemplate) => {
    const name = typeById.get(t.taskTypeId)?.name ?? 'mẫu';
    if (!(await confirm({ title: 'Xóa mẫu đầu việc?', message: `Bỏ "${name}" khỏi danh sách mẫu. Đầu việc đã tạo không bị ảnh hưởng.`, danger: true, confirmText: 'Xóa' }))) return;
    db.remove('taskTemplates', t.id);
    toast.success(`Đã xóa "${name}"`);
  };
  const copyFromCompetition = () => {
    const base = allTpl.filter((t) => t.competitionId === competition.id && !t.stageId);
    const toAdd = base.filter((b) => !tpls.some((t) => t.taskTypeId === b.taskTypeId));
    if (!toAdd.length) return toast.info('Không có mẫu nào cần sao chép');
    db.insertMany(
      'taskTemplates',
      toAdd.map((b, i) => ({ competitionId: competition.id, stageId: scope, taskTypeId: b.taskTypeId, isDefaultSelected: b.isDefaultSelected, sortOrder: tpls.length + i })),
    );
    toast.success(`Đã sao chép ${toAdd.length} mẫu từ cấu hình chung`);
  };

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <ListChecks size={16} /> Mẫu đầu việc
          </span>
        }
        description="Các loại đầu việc tự động gợi ý khi tạo trận của giải. Bảng/vòng có mẫu riêng sẽ dùng mẫu riêng thay cho mẫu chung."
      />
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-end gap-2">
          {compSeasons.length > 1 && (
            <Select
              label="Mùa giải"
              value={seasonId}
              onChange={(e) => (setSeasonId(e.target.value), setScope(''))}
              options={compSeasons.map((s) => ({ value: s.id, label: `${s.name}${s.isCurrent ? ' (hiện tại)' : ''}` }))}
            />
          )}
          <Select
            label="Áp dụng cho"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            options={[
              { value: '', label: 'Toàn giải (mặc định)' },
              ...stages.map((s) => ({ value: s.id, label: `${s.name}${stageCounts.get(s.id) ? ` · ${stageCounts.get(s.id)} mẫu riêng` : ''}` })),
            ]}
          />
          {canEdit && scopeStage && (
            <Button variant="outline" size="md" onClick={copyFromCompetition}>
              Sao chép từ mẫu chung
            </Button>
          )}
        </div>

        {tpls.length === 0 ? (
          <EmptyState
            title={scopeStage ? `"${scopeStage.name}" chưa có mẫu riêng` : 'Chưa có mẫu đầu việc'}
            description={scopeStage ? 'Trận thuộc bảng/vòng này sẽ dùng mẫu chung của giải.' : 'Thêm loại đầu việc bên dưới.'}
          />
        ) : (
          <ul className="flex flex-col gap-1.5">
            {tpls.map((t, i) => {
              const tt = typeById.get(t.taskTypeId);
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-md border border-border px-3 py-2">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: tt?.color ?? '#999' }} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      {tt?.name ?? 'Loại đã xóa'} {tt && !tt.isActive && <Badge variant="outline">Ngừng sử dụng</Badge>}
                    </div>
                    {tt && <div className="text-xs text-fg-muted">Hạn: {deadlineLabel(tt.deadlineAnchor, tt.deadlineOffsetMin)}</div>}
                  </div>
                  <Switch
                    checked={t.isDefaultSelected}
                    disabled={!canEdit}
                    label="Chọn sẵn"
                    onChange={(v) => db.update('taskTemplates', t.id, { isDefaultSelected: v })}
                  />
                  {canEdit && (
                    <div className="flex gap-0.5">
                      <Button size="xs" variant="ghost" aria-label="Lên" disabled={i === 0} onClick={() => move(t, -1)}>
                        <ArrowUp size={13} />
                      </Button>
                      <Button size="xs" variant="ghost" aria-label="Xuống" disabled={i === tpls.length - 1} onClick={() => move(t, 1)}>
                        <ArrowDown size={13} />
                      </Button>
                      <Button size="xs" variant="ghost" aria-label="Xóa" onClick={() => void remove(t)}>
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canEdit && (
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <Select
              label="Thêm loại đầu việc"
              value={addType}
              placeholder={available.length ? '— Chọn loại —' : 'Đã thêm tất cả'}
              options={available.map((t) => ({ value: t.id, label: t.name }))}
              onChange={(e) => setAddType(e.target.value)}
              wrapperClassName="min-w-[240px]"
            />
            <Button icon={<Plus size={14} />} disabled={!addType} onClick={add}>
              Thêm
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
