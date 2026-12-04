import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Download, History, RotateCcw } from 'lucide-react';
import { loadMoreActivityLogs, useCollection, useDbStore, useLookup } from '@/data';
import { useAuth } from '@/auth';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Table, TBody, TD, TH, THead, TR, type BadgeVariant } from '@/components/ui';
import { FilterBar, SearchInput, StaffAvatar, normalizeVN } from '@/components/shared';
import { exportCSV } from '@/lib/csv';
import { addDaysStr, formatVN, fromLocalInput, localDateStr } from '@/lib/time';
import type { ActivityLog } from '@/types';
import { ACTION_LABEL, ENTITY_LABEL, FIELD_LABEL, diffSnapshots, formatValue, snapshotLabel, type FieldChange } from './lib/diff';

const PAGE = 100;

const actionTone = (a: string): BadgeVariant =>
  a === 'create' ? 'success' : a === 'delete' ? 'danger' : a === 'override' ? 'warning' : a === 'publish' || a === 'import' ? 'primary' : a === 'revert' ? 'info' : 'default';

const ENTITY_ROUTE: Record<string, (id: string) => string> = {
  matches: (id) => `/matches?id=${id}`,
  competitions: (id) => `/competitions/${id}`,
  busySlots: () => '/busy',
  assignments: () => '/board',
};

export default function ActivityPage() {
  const { currentStaff, isManager } = useAuth();
  const logs = useCollection('activityLogs');
  const staffMap = useLookup('staff');
  const matchMap = useLookup('matches');
  const compMap = useLookup('competitions');
  const roleMap = useLookup('assignmentRoles');
  const channelMap = useLookup('broadcastChannels');
  const platformMap = useLookup('socialPlatforms');

  const [actor, setActor] = useState('');
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState(() => addDaysStr(localDateStr(new Date()), -30));
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const hasMore = useDbStore((s) => s.activityLogsHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadOlder = async () => {
    setLoadingMore(true);
    try {
      await loadMoreActivityLogs();
      setLimit((x) => x + PAGE);
    } finally {
      setLoadingMore(false);
    }
  };

  const visible = useMemo(
    () => (isManager ? logs : logs.filter((l) => l.actorId === currentStaff?.id)).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [logs, isManager, currentStaff?.id],
  );

  const resolveId = (field: string, v: unknown): string | undefined => {
    if (typeof v !== 'string') {
      if (Array.isArray(v) && v.every((x) => typeof x === 'string')) {
        const map = field === 'channelIds' ? channelMap : field === 'platformIds' || field === 'defaultPlatformIds' ? platformMap : null;
        if (map) return v.map((x) => map.get(x as string)?.name ?? x).join(', ') || '(trống)';
      }
      return undefined;
    }
    if (['staffId', 'assigneeId', 'ownerId', 'overriddenBy', 'fromStaffId', 'toStaffId', 'publishedBy', 'createdBy', 'updatedBy'].includes(field))
      return staffMap.get(v)?.displayName;
    if (field === 'matchId') return matchMap.get(v)?.title;
    if (field === 'competitionId') return compMap.get(v)?.name;
    if (field === 'roleId') return roleMap.get(v)?.name;
    return undefined;
  };

  const describeLog = (l: ActivityLog) => {
    const snap = l.after ?? l.before;
    let label = snapshotLabel(snap);
    if (!label && l.entity === 'assignments' && snap && typeof snap === 'object') {
      const s = snap as { staffId?: string; matchId?: string };
      label = `${staffMap.get(s.staffId ?? '')?.displayName ?? '?'} → ${matchMap.get(s.matchId ?? '')?.title ?? '?'}`;
    }
    if (!label && l.entity === 'busySlots' && snap && typeof snap === 'object') {
      const s = snap as { staffId?: string; startAt?: string; endAt?: string };
      label = `${staffMap.get(s.staffId ?? '')?.displayName ?? '?'} ${formatVN(s.startAt, 'HH:mm dd/MM')}–${formatVN(s.endAt, 'HH:mm dd/MM')}`;
    }
    return label ?? l.entityId.slice(0, 8);
  };

  const filtered = useMemo(() => {
    const fromIso = from ? fromLocalInput(from, '00:00') : '';
    const toIso = to ? fromLocalInput(addDaysStr(to, 1), '00:00') : '';
    const nq = normalizeVN(q.trim());
    return visible.filter((l) => {
      if (actor && (l.actorId ?? '') !== (actor === '__system' ? '' : actor)) return false;
      if (entity && l.entity !== entity) return false;
      if (action && l.action !== action) return false;
      if (fromIso && l.createdAt < fromIso) return false;
      if (toIso && l.createdAt >= toIso) return false;
      if (nq) {
        const hay = normalizeVN(`${describeLog(l)} ${l.note ?? ''} ${l.entityId} ${staffMap.get(l.actorId ?? '')?.displayName ?? ''} ${ENTITY_LABEL[l.entity] ?? l.entity}`);
        if (!hay.includes(nq)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, actor, entity, action, from, to, q, staffMap, matchMap]);

  const entities = useMemo(() => [...new Set(visible.map((l) => l.entity))].sort(), [visible]);
  const actions = useMemo(() => [...new Set(visible.map((l) => l.action))].sort(), [visible]);
  const actors = useMemo(() => [...new Set(visible.map((l) => l.actorId ?? ''))], [visible]);

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const reset = () => {
    setActor('');
    setEntity('');
    setAction('');
    setFrom(addDaysStr(localDateStr(new Date()), -30));
    setTo('');
    setQ('');
    setLimit(PAGE);
  };

  const exportRows = () =>
    exportCSV(
      filtered.map((l) => ({
        'Thời gian': formatVN(l.createdAt, 'dd/MM/yyyy HH:mm:ss'),
        'Người thực hiện': staffMap.get(l.actorId ?? '')?.displayName ?? 'Hệ thống',
        'Hành động': ACTION_LABEL[l.action] ?? l.action,
        'Đối tượng': ENTITY_LABEL[l.entity] ?? l.entity,
        'Bản ghi': describeLog(l),
        'Trường thay đổi': diffSnapshots(l.before, l.after)
          .map((c) => FIELD_LABEL[c.field] ?? c.field)
          .join(', '),
        'Ghi chú': l.note ?? '',
      })),
      `lich-su-hoat-dong-${localDateStr(new Date())}.csv`,
    );

  const fmtVal = (field: string, v: unknown) => resolveId(field, v) ?? formatValue(v, (iso) => formatVN(iso, 'HH:mm dd/MM/yyyy'));

  return (
    <div>
      <PageHeader
        title="Lịch sử hoạt động"
        description={isManager ? 'Ai đã làm gì, lúc nào — toàn bộ hệ thống' : 'Các thao tác do bạn thực hiện'}
        actions={
          <Button variant="outline" size="sm" icon={<Download size={15} />} onClick={exportRows} disabled={!filtered.length}>
            Xuất CSV
          </Button>
        }
      />

      <FilterBar
        actions={
          <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={reset}>
            Đặt lại
          </Button>
        }
      >
        <SearchInput value={q} onChange={setQ} placeholder="Tìm theo tên bản ghi, ghi chú…" />
        {isManager && (
          <Select
            label="Người thực hiện"
            value={actor}
            onChange={(e) => setActor(e.target.value)}
            placeholder="Tất cả"
            options={actors
              .map((id) => ({ value: id || '__system', label: id ? staffMap.get(id)?.displayName ?? id.slice(0, 8) : 'Hệ thống' }))
              .sort((a, b) => a.label.localeCompare(b.label, 'vi'))}
          />
        )}
        <Select
          label="Đối tượng"
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
          placeholder="Tất cả"
          options={entities.map((e) => ({ value: e, label: ENTITY_LABEL[e] ?? e }))}
        />
        <Select
          label="Hành động"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder="Tất cả"
          options={actions.map((a) => ({ value: a, label: ACTION_LABEL[a] ?? a }))}
        />
        <Input label="Từ ngày" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="Đến ngày" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </FilterBar>

      <div className="mb-2 text-xs text-fg-muted">{filtered.length} bản ghi</div>

      {!filtered.length ? (
        <EmptyState icon={<History size={32} strokeWidth={1.5} />} title="Không có hoạt động" description="Thử mở rộng khoảng thời gian hoặc bỏ bớt bộ lọc." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <THead>
              <TR>
                <TH className="w-8" />
                <TH>Thời gian</TH>
                <TH>Người thực hiện</TH>
                <TH>Hành động</TH>
                <TH>Đối tượng</TH>
                <TH>Bản ghi</TH>
                <TH>Thay đổi</TH>
              </TR>
            </THead>
            <TBody>
              {filtered.slice(0, limit).map((l) => {
                const changes = diffSnapshots(l.before, l.after);
                const isOpen = open.has(l.id);
                const route = ENTITY_ROUTE[l.entity]?.(l.entityId);
                return (
                  <Fragment key={l.id}>
                    <TR className="cursor-pointer" onClick={() => toggle(l.id)}>
                      <TD className="text-fg-muted">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</TD>
                      <TD className="whitespace-nowrap text-xs">{formatVN(l.createdAt, 'dd/MM/yyyy HH:mm:ss')}</TD>
                      <TD>{l.actorId ? <StaffAvatar staffId={l.actorId} size="xs" showName /> : <span className="text-xs text-fg-muted">Hệ thống</span>}</TD>
                      <TD>
                        <Badge variant={actionTone(l.action)}>{ACTION_LABEL[l.action] ?? l.action}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap text-xs">{ENTITY_LABEL[l.entity] ?? l.entity}</TD>
                      <TD className="max-w-[260px]">
                        <div className="truncate text-sm">{describeLog(l)}</div>
                        {l.note && <div className="truncate text-xs text-warning">Ghi chú: {l.note}</div>}
                      </TD>
                      <TD className="max-w-[240px] text-xs text-fg-muted">
                        <div className="truncate">
                          {l.action === 'update' || l.action === 'override'
                            ? changes.map((c) => FIELD_LABEL[c.field] ?? c.field).join(', ') || '(không đổi)'
                            : `${changes.length} trường`}
                        </div>
                      </TD>
                    </TR>
                    {isOpen && (
                      <TR>
                        <TD colSpan={7} className="bg-bg-muted/50">
                          <LogDetail log={l} changes={changes} fmtVal={fmtVal} route={route} />
                        </TD>
                      </TR>
                    )}
                  </Fragment>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}
      {(filtered.length > limit || hasMore) && (
        <div className="mt-3 flex justify-center">
          {filtered.length > limit ? (
            <Button variant="outline" size="sm" onClick={() => setLimit((x) => x + PAGE)}>
              Xem thêm ({filtered.length - limit})
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => void loadOlder()} disabled={loadingMore}>
              {loadingMore ? 'Đang tải…' : 'Tải thêm'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function LogDetail({
  log,
  changes,
  fmtVal,
  route,
}: {
  log: ActivityLog;
  changes: FieldChange[];
  fmtVal: (field: string, v: unknown) => string;
  route?: string;
}) {
  const [raw, setRaw] = useState(false);
  const single = log.action === 'create' || log.action === 'delete' || log.before == null || log.after == null;
  return (
    <div className="space-y-2 py-1">
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span>ID: {log.entityId}</span>
        {route && log.action !== 'delete' && (
          <Link to={route} className="text-primary hover:underline">
            Mở bản ghi
          </Link>
        )}
        <button className="text-primary hover:underline" onClick={() => setRaw((r) => !r)}>
          {raw ? 'Xem dạng bảng' : 'Xem JSON gốc'}
        </button>
      </div>
      {log.note && <div className="text-sm"><span className="font-medium">Ghi chú / lý do:</span> {log.note}</div>}
      {raw ? (
        <div className="grid gap-2 md:grid-cols-2">
          <JsonBox title="Trước" value={log.before} />
          <JsonBox title="Sau" value={log.after} />
        </div>
      ) : !changes.length ? (
        <div className="text-xs text-fg-muted">Không có trường dữ liệu nào thay đổi.</div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-xs">
            <thead className="bg-bg-muted text-left text-fg-muted">
              <tr>
                <th className="px-3 py-1.5 font-medium">Trường</th>
                {!single || log.before != null ? <th className="px-3 py-1.5 font-medium">Trước</th> : null}
                {!single || log.after != null ? <th className="px-3 py-1.5 font-medium">Sau</th> : null}
              </tr>
            </thead>
            <tbody>
              {changes.map((c) => (
                <tr key={c.field} className="border-t border-border align-top">
                  <td className="whitespace-nowrap px-3 py-1.5 font-medium">{FIELD_LABEL[c.field] ?? c.field}</td>
                  {(!single || log.before != null) && (
                    <td className="px-3 py-1.5">
                      <pre className="whitespace-pre-wrap break-all font-sans text-danger line-through decoration-danger/40">{fmtVal(c.field, c.before)}</pre>
                    </td>
                  )}
                  {(!single || log.after != null) && (
                    <td className="px-3 py-1.5">
                      <pre className="whitespace-pre-wrap break-all font-sans text-success">{fmtVal(c.field, c.after)}</pre>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function JsonBox({ title, value }: { title: string; value: unknown }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-fg-muted">{title}</div>
      <pre className="scrollbar-thin max-h-72 overflow-auto rounded-md border border-border bg-surface p-2 text-[11px]">
        {value === undefined ? '—' : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
