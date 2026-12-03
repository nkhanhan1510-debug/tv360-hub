import { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { useCollection } from '@/data';
import { StaffAvatar } from '@/components/shared';
import { Badge, Button, Card, CardHeader, EmptyState, Select } from '@/components/ui';
import { formatVN } from '@/lib/time';
import type { ID } from '@/types';

const ENTITY_LABEL: Record<string, string> = {
  competitions: 'Giải đấu',
  seasons: 'Mùa giải',
  stages: 'Bảng/vòng',
  competitionLinks: 'Link tài nguyên',
  taskTemplates: 'Mẫu đầu việc',
  matches: 'Trận',
};
const ACTION_LABEL: Record<string, { label: string; variant: 'success' | 'info' | 'danger' | 'warning' | 'default' }> = {
  create: { label: 'Tạo', variant: 'success' },
  update: { label: 'Sửa', variant: 'info' },
  delete: { label: 'Xóa', variant: 'danger' },
  import: { label: 'Import', variant: 'info' },
  clone: { label: 'Nhân bản', variant: 'success' },
  hide: { label: 'Ẩn', variant: 'warning' },
  show: { label: 'Hiện', variant: 'success' },
  reorder: { label: 'Sắp xếp', variant: 'default' },
  set_current: { label: 'Đặt hiện tại', variant: 'info' },
  override: { label: 'Ghi đè', variant: 'warning' },
};

const describe = (before: unknown, after: unknown): string => {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const name = (a.title ?? a.name ?? b.title ?? b.name) as string | undefined;
  if (before && after) {
    const keys = Object.keys(a).filter((k) => !['updatedAt', 'createdAt', 'id', 'updatedBy'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    return `${name ? `"${name}" — ` : ''}${keys.length ? `thay đổi: ${keys.slice(0, 6).join(', ')}` : ''}`;
  }
  return name ? `"${name}"` : '';
};

export function HistoryPanel({ competitionId }: { competitionId: ID }) {
  const logs = useCollection('activityLogs');
  const seasons = useCollection('seasons');
  const stages = useCollection('stages');
  const links = useCollection('competitionLinks');
  const tpls = useCollection('taskTemplates');
  const matches = useCollection('matches');
  const [entity, setEntity] = useState('');
  const [limit, setLimit] = useState(50);

  const ids = useMemo(() => {
    const s = new Set<ID>([competitionId]);
    const seasonIds = new Set(seasons.filter((x) => x.competitionId === competitionId).map((x) => x.id));
    seasonIds.forEach((x) => s.add(x));
    stages.forEach((x) => seasonIds.has(x.seasonId) && s.add(x.id));
    links.forEach((x) => x.competitionId === competitionId && s.add(x.id));
    tpls.forEach((x) => x.competitionId === competitionId && s.add(x.id));
    matches.forEach((x) => x.competitionId === competitionId && s.add(x.id));
    return s;
  }, [competitionId, seasons, stages, links, tpls, matches]);

  const list = useMemo(
    () =>
      logs
        .filter((l) => {
          if (entity && l.entity !== entity) return false;
          if (ids.has(l.entityId)) return true;
          // deleted records: fall back to competitionId in snapshot
          const snap = (l.before ?? l.after) as Record<string, unknown> | undefined;
          return !!snap && snap.competitionId === competitionId;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [logs, ids, entity, competitionId],
  );

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <History size={16} /> Lịch sử thay đổi
          </span>
        }
        actions={
          <Select
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
            placeholder="Tất cả đối tượng"
            options={Object.entries(ENTITY_LABEL).map(([value, label]) => ({ value, label }))}
          />
        }
      />
      <div className="p-4">
        {list.length === 0 ? (
          <EmptyState icon={<History size={28} strokeWidth={1.5} />} title="Chưa có lịch sử" />
        ) : (
          <ol className="flex flex-col divide-y divide-border">
            {list.slice(0, limit).map((l) => {
              const act = ACTION_LABEL[l.action] ?? { label: l.action, variant: 'default' as const };
              return (
                <li key={l.id} className="flex flex-wrap items-start gap-3 py-2.5">
                  <span className="w-32 shrink-0 text-xs text-fg-muted">{formatVN(l.createdAt)}</span>
                  <span className="w-28 shrink-0">{l.actorId ? <StaffAvatar staffId={l.actorId} size="xs" showName /> : <span className="text-xs text-fg-muted">Hệ thống</span>}</span>
                  <div className="min-w-0 flex-1 text-sm">
                    <Badge variant={act.variant}>{act.label}</Badge> <span className="font-medium">{ENTITY_LABEL[l.entity] ?? l.entity}</span>{' '}
                    <span className="text-fg-muted">{describe(l.before, l.after)}</span>
                    {l.note && <div className="text-xs text-fg-muted">Ghi chú: {l.note}</div>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {list.length > limit && (
          <div className="mt-3 text-center">
            <Button size="sm" variant="outline" onClick={() => setLimit((n) => n + 50)}>
              Xem thêm ({list.length - limit})
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
