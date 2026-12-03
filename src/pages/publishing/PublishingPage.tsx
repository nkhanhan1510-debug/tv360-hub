import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlarmClock, CheckCircle2, Copy, Download, ExternalLink, Info, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  Button,
  Checkbox,
  EmptyState,
  Input,
  Menu,
  PageHeader,
  Select,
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
import { formatVN, localDateStr, nowISO } from '@/lib/time';
import { cn } from '@/lib/cn';
import type { ID, PublishingRecord, PublishingStatus } from '@/types';
import { PUBLISHING_STATUS_LABEL } from '@/types';
import { useOwnPerms } from '@/pages/tasks/utils';
import { PUBLISHING_STATUS_ORDER, PublishingFormModal, isUrl } from './PublishingFormModal';

const STATUS_OPTIONS = PUBLISHING_STATUS_ORDER.map((s) => ({ value: s, label: PUBLISHING_STATUS_LABEL[s] }));

/** Scheduled time passed but not yet published (and not cancelled/removed). */
export function isPublishingOverdue(r: PublishingRecord, now = Date.now()) {
  return !!r.scheduledAt && (r.status === 'scheduled' || r.status === 'unscheduled' || r.status === 'error') && new Date(r.scheduledAt).getTime() < now;
}

export default function PublishingPage() {
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const perms = useOwnPerms();
  const records = useCollection('publishingRecords');
  const platforms = useCollection('socialPlatforms');
  const competitions = useCollection('competitions');
  const staff = useCollection('staff');
  const matches = useLookup('matches');
  const tasks = useLookup('tasks');
  const platformMap = useLookup('socialPlatforms');
  const staffMap = useLookup('staff');
  const compMap = useLookup('competitions');

  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setSp(next, { replace: true });
  };
  const platform = sp.get('platform') ?? '';
  const status = sp.get('status') ?? '';
  const competition = sp.get('competition') ?? '';
  const owner = sp.get('owner') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const q = sp.get('q') ?? '';
  const overdueOnly = sp.get('filter') === 'overdue';
  const editId = sp.get('id');

  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [creating, setCreating] = useState(false);

  const editRecord = editId ? (records.find((r) => r.id === editId) ?? null) : null;
  const compOf = (r: PublishingRecord) => {
    const m = r.matchId ? matches.get(r.matchId) : undefined;
    if (m) return m.competitionId;
    const t = r.taskId ? tasks.get(r.taskId) : undefined;
    return t?.competitionId ?? null;
  };
  const refTime = (r: PublishingRecord) => r.publishedAt ?? r.scheduledAt ?? (r.matchId ? matches.get(r.matchId)?.startAt : null) ?? r.createdAt;

  // all filters except platform → used for tab counts
  const base = useMemo(() => {
    const nq = normalizeVN(q.trim());
    return records
      .filter((r) => !status || r.status === status)
      .filter((r) => !competition || compOf(r) === competition)
      .filter((r) => !owner || (owner === 'me' ? r.ownerId === perms.me : owner === 'none' ? !r.ownerId : r.ownerId === owner))
      .filter((r) => !overdueOnly || isPublishingOverdue(r))
      .filter((r) => {
        if (!from && !to) return true;
        const d = localDateStr(refTime(r));
        return (!from || d >= from) && (!to || d <= to);
      })
      .filter((r) => {
        if (!nq) return true;
        const m = r.matchId ? matches.get(r.matchId) : undefined;
        return normalizeVN([r.title, r.contentType, r.pageName, r.note, r.postUrl, m?.title, staffMap.get(r.ownerId ?? '')?.displayName].join(' ')).includes(nq);
      })
      .sort((a, b) => refTime(b).localeCompare(refTime(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, status, competition, owner, overdueOnly, from, to, q, matches, tasks, staffMap, perms.me]);

  const filtered = useMemo(() => base.filter((r) => !platform || r.platformId === platform), [base, platform]);
  const visibleSelected = filtered.filter((r) => selected.has(r.id));
  const overdueCount = filtered.filter((r) => isPublishingOverdue(r)).length;
  const hasFilters = !!(status || competition || owner || from || to || q || overdueOnly);

  const sortedPlatforms = [...platforms].filter((p) => p.isActive || records.some((r) => r.platformId === p.id)).sort((a, b) => a.sortOrder - b.sortOrder);
  const tabItems = [
    { value: '', label: 'Tất cả', count: base.length },
    ...sortedPlatforms.map((p) => ({ value: p.id, label: p.name, count: base.filter((r) => r.platformId === p.id).length })),
  ];

  const canEdit = (r: PublishingRecord) => perms.canEditOwned(r.ownerId);

  // ---------- actions ----------
  const markPublished = async (r: PublishingRecord) => {
    const res = await confirm({
      title: 'Đánh dấu đã đăng',
      message: `"${r.title}" — nhập URL bài đăng. Giờ đăng thực tế sẽ là bây giờ.`,
      confirmText: 'Đánh dấu đã đăng',
      input: { label: 'URL bài đăng', placeholder: 'https://…', required: true },
    });
    if (typeof res !== 'string') return;
    const url = res.trim();
    if (!isUrl(url)) {
      toast.error('URL không hợp lệ', 'URL phải bắt đầu bằng http:// hoặc https://');
      return;
    }
    db.update('publishingRecords', r.id, { status: 'published', postUrl: url, publishedAt: nowISO() }, { action: 'publish' });
    toast.success('Đã đánh dấu đã đăng', r.title);
  };

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Đã sao chép URL');
    } catch {
      toast.error('Không sao chép được', url);
    }
  };

  const removeOne = async (r: PublishingRecord) => {
    const ok = await confirm({ title: 'Xóa bản ghi?', message: `"${r.title}" sẽ bị xóa.`, danger: true, confirmText: 'Xóa' });
    if (!ok) return;
    db.remove('publishingRecords', r.id);
    toast.success('Đã xóa bản ghi');
  };

  const bulkIds = () => {
    const ids = visibleSelected.filter(canEdit).map((r) => r.id);
    if (!ids.length) toast.warning('Không có bản ghi nào bạn được phép sửa');
    return ids;
  };
  const bulkStatus = (s: PublishingStatus) => {
    const ids = bulkIds();
    if (!ids.length) return;
    const now = nowISO();
    db.updateMany('publishingRecords', ids, (r) => (s === 'published' && !r.publishedAt ? { status: s, publishedAt: now } : { status: s }), {
      action: 'bulk_status',
    });
    toast.success(`Đã cập nhật ${ids.length} bản ghi → ${PUBLISHING_STATUS_LABEL[s]}`);
    setSelected(new Set());
  };
  const bulkDelete = async () => {
    const ids = bulkIds();
    if (!ids.length) return;
    const ok = await confirm({ title: `Xóa ${ids.length} bản ghi?`, message: 'Thao tác không thể hoàn tác.', danger: true, confirmText: 'Xóa' });
    if (!ok) return;
    db.removeMany('publishingRecords', ids);
    toast.success(`Đã xóa ${ids.length} bản ghi`);
    setSelected(new Set());
  };
  const toggleSel = (id: ID, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const exportRows = () =>
    filtered.map((r) => {
      const m = r.matchId ? matches.get(r.matchId) : undefined;
      return {
        'Tiêu đề': r.title,
        'Trận': m?.title ?? '',
        'Giải': compMap.get(compOf(r) ?? '')?.name ?? '',
        'Đầu việc': r.taskId ? (tasks.get(r.taskId)?.title ?? '') : '',
        'Loại nội dung': r.contentType ?? '',
        'Nền tảng': platformMap.get(r.platformId ?? '')?.name ?? '',
        'Trang/kênh': r.pageName ?? '',
        'Người phụ trách': staffMap.get(r.ownerId ?? '')?.displayName ?? '',
        'Giờ dự kiến': r.scheduledAt ? formatVN(r.scheduledAt) : '',
        'Giờ đăng': r.publishedAt ? formatVN(r.publishedAt) : '',
        'Trạng thái': PUBLISHING_STATUS_LABEL[r.status],
        'Trễ lịch': isPublishingOverdue(r) ? 'Có' : '',
        'URL': r.postUrl ?? '',
        'Ghi chú': r.note ?? '',
      };
    });
  const fileName = `xuat-ban_${localDateStr(new Date())}`;

  const competitionOptions = [...competitions].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.id, label: c.name }));
  const staffOptions = [
    ...(perms.me ? [{ value: 'me', label: 'Của tôi' }] : []),
    { value: 'none', label: '— Chưa giao —' },
    ...staff
      .filter((s) => s.status !== 'left')
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'))
      .map((s) => ({ value: s.id, label: s.displayName })),
  ];

  return (
    <div>
      <PageHeader
        title="Theo dõi xuất bản"
        description="Trạng thái đăng nội dung lên các nền tảng"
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
                { label: 'Xuất Excel (XLSX)', onClick: () => exportXLSX(exportRows(), fileName, 'Xuất bản') },
              ]}
            />
            {perms.canCreate && (
              <Button icon={<Plus size={14} />} onClick={() => setCreating(true)}>
                Thêm bản ghi
              </Button>
            )}
          </>
        }
      >
        <div className="flex items-start gap-2 rounded-md border border-border bg-bg-muted px-3 py-2 text-xs text-fg-muted">
          <Info size={14} className="mt-0.5 shrink-0" />
          <span>
            Đây là hệ thống <b className="text-fg">theo dõi</b> việc đăng bài — không tự động đăng lên mạng xã hội. Sau khi đăng thủ công, bấm
            "Đánh dấu đã đăng" và dán URL bài viết.
          </span>
        </div>
        <Tabs items={tabItems} value={platform} onChange={(v) => setParam({ platform: v })} />
      </PageHeader>

      <FilterBar
        actions={
          hasFilters ? (
            <Button
              variant="ghost"
              size="sm"
              icon={<X size={14} />}
              onClick={() => setSp(platform ? new URLSearchParams({ platform }) : new URLSearchParams(), { replace: true })}
            >
              Xóa lọc
            </Button>
          ) : undefined
        }
      >
        <SearchInput value={q} onChange={(v) => setParam({ q: v })} placeholder="Tìm tiêu đề, trận, trang, URL…" className="w-56" />
        <Select value={status} onChange={(e) => setParam({ status: e.target.value })} placeholder="Tất cả trạng thái" options={STATUS_OPTIONS} wrapperClassName="w-40" />
        <Select
          value={competition}
          onChange={(e) => setParam({ competition: e.target.value })}
          placeholder="Tất cả giải"
          options={competitionOptions}
          wrapperClassName="w-44"
        />
        <Select value={owner} onChange={(e) => setParam({ owner: e.target.value })} placeholder="Tất cả người phụ trách" options={staffOptions} wrapperClassName="w-48" />
        <Input type="date" value={from} onChange={(e) => setParam({ from: e.target.value })} title="Từ ngày" wrapperClassName="w-36" />
        <Input type="date" value={to} onChange={(e) => setParam({ to: e.target.value })} title="Đến ngày" wrapperClassName="w-36" />
        <Checkbox checked={overdueOnly} onChange={(e) => setParam({ filter: e.target.checked ? 'overdue' : null })} label="Trễ lịch đăng" />
      </FilterBar>

      <div className="mb-3 text-sm text-fg-muted">
        {filtered.length} bản ghi
        {overdueCount > 0 && <span className="ml-1 font-semibold text-danger">· {overdueCount} trễ lịch đăng</span>}
      </div>

      {visibleSelected.length > 0 && (
        <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary-soft px-3 py-2 text-sm">
          <b>Đã chọn {visibleSelected.length}</b>
          <select className="field h-8 w-auto py-0 text-xs" value="" onChange={(e) => e.target.value && bulkStatus(e.target.value as PublishingStatus)}>
            <option value="">Đổi trạng thái…</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {perms.canCreate && (
            <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={bulkDelete}>
              Xóa
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Bỏ chọn
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="Chưa có bản ghi xuất bản"
          description={hasFilters || platform ? 'Thử bỏ bớt bộ lọc.' : 'Bản ghi được gợi ý tạo khi đầu việc hoàn thành, hoặc thêm thủ công.'}
          action={
            perms.canCreate ? (
              <Button icon={<Plus size={14} />} onClick={() => setCreating(true)}>
                Thêm bản ghi
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH className="w-8">
                <Checkbox
                  checked={filtered.every((r) => selected.has(r.id))}
                  onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((r) => r.id)) : new Set())}
                  aria-label="Chọn tất cả"
                />
              </TH>
              <TH>Nội dung</TH>
              <TH>Trận / Đầu việc</TH>
              <TH>Nền tảng · Trang</TH>
              <TH>Phụ trách</TH>
              <TH>Dự kiến</TH>
              <TH>Đã đăng</TH>
              <TH>Trạng thái</TH>
              <TH className="text-right">Thao tác</TH>
            </TR>
          </THead>
          <TBody>
            {filtered.map((r) => {
              const m = r.matchId ? matches.get(r.matchId) : undefined;
              const t = r.taskId ? tasks.get(r.taskId) : undefined;
              const overdue = isPublishingOverdue(r);
              const editable = canEdit(r);
              return (
                <TR key={r.id} selected={selected.has(r.id)} className={cn(overdue && 'bg-danger-soft/40')}>
                  <TD>
                    <Checkbox checked={selected.has(r.id)} onChange={(e) => toggleSel(r.id, e.target.checked)} />
                  </TD>
                  <TD className="max-w-[260px]">
                    <button className="text-left font-medium hover:text-primary" onClick={() => setParam({ id: r.id })}>
                      {r.title}
                    </button>
                    {r.contentType && <div className="text-xs text-fg-muted">{r.contentType}</div>}
                  </TD>
                  <TD className="max-w-[240px]">
                    {m ? (
                      <div className="flex items-center gap-1.5">
                        <CompetitionBadge competitionId={m.competitionId} />
                        <span className="truncate text-xs">{m.title}</span>
                      </div>
                    ) : (
                      <span className="text-xs text-fg-muted">—</span>
                    )}
                    {t && <div className="truncate text-xs text-fg-muted">↳ {t.title}</div>}
                  </TD>
                  <TD>
                    <div className="text-sm">{platformMap.get(r.platformId ?? '')?.name ?? '—'}</div>
                    {r.pageName && <div className="text-xs text-fg-muted">{r.pageName}</div>}
                  </TD>
                  <TD>
                    {r.ownerId ? <StaffAvatar staffId={r.ownerId} size="xs" showName /> : <span className="text-xs text-fg-muted">Chưa giao</span>}
                  </TD>
                  <TD className="whitespace-nowrap text-xs">
                    {r.scheduledAt ? (
                      <span className={cn('inline-flex items-center gap-1', overdue ? 'font-semibold text-danger' : 'text-fg-muted')}>
                        {overdue && <AlarmClock size={12} />}
                        {formatVN(r.scheduledAt, 'HH:mm dd/MM')}
                        {overdue && ' · Trễ'}
                      </span>
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </TD>
                  <TD className="whitespace-nowrap text-xs text-fg-muted">{r.publishedAt ? formatVN(r.publishedAt, 'HH:mm dd/MM') : '—'}</TD>
                  <TD>
                    <StatusBadge kind="publishing" status={r.status} />
                  </TD>
                  <TD>
                    <div className="flex justify-end gap-1">
                      {editable && r.status !== 'published' && (
                        <Button size="xs" variant="outline" icon={<CheckCircle2 size={12} />} onClick={() => markPublished(r)}>
                          Đánh dấu đã đăng
                        </Button>
                      )}
                      {r.postUrl && (
                        <>
                          <Button size="icon" variant="ghost" title="Mở bài đăng" onClick={() => window.open(r.postUrl, '_blank', 'noopener,noreferrer')}>
                            <ExternalLink size={14} />
                          </Button>
                          <Button size="icon" variant="ghost" title="Sao chép URL" onClick={() => copyUrl(r.postUrl!)}>
                            <Copy size={14} />
                          </Button>
                        </>
                      )}
                      <Button size="icon" variant="ghost" title={editable ? 'Sửa' : 'Xem'} onClick={() => setParam({ id: r.id })}>
                        <Pencil size={14} />
                      </Button>
                      {editable && (
                        <Button size="icon" variant="ghost" className="text-danger" title="Xóa" onClick={() => removeOne(r)}>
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
      )}

      <PublishingFormModal open={creating} onClose={() => setCreating(false)} record={null} defaults={{ platformId: platform || null }} />
      <PublishingFormModal open={!!editRecord} onClose={() => setParam({ id: null })} record={editRecord} />
    </div>
  );
}
