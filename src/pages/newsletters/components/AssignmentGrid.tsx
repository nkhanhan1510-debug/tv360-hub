import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { isManagerRole, useAuth } from '@/auth';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Checkbox, useToast } from '@/components/ui';
import { useCollection, useSettings } from '@/data';
import { ensureDays, NEWSLETTER_TASK_KINDS, newsletterInterval } from '@/features/newsletters';
import { checkStaffSlot } from '@/lib/conflicts';
import { cn } from '@/lib/cn';
import { formatVN, fromLocalInput, weekDays } from '@/lib/time';
import type { DateStr, Newsletter, NewsletterTask, NewsletterTaskKind } from '@/types';
import { AdBadges, AdBrandSelect, brandsFor, setBrands } from '@/features/ads';
import { assignedCount, byTime, canEditNewsletters, setTaskStaff, STAFF_NONE_LABEL, TASK_LABEL } from '../lib';

interface Props {
  weekStartDate: DateStr;
  onOpenDay: (date: DateStr) => void;
}

type TasksByNl = Map<string, NewsletterTask[]>;

function OwnerBadge({ count, published }: { count: number; published: boolean }) {
  if (count === 4) return <Badge variant="success">Đủ người</Badge>;
  if (count === 0) return <Badge variant={published ? 'default' : 'danger'}>Chưa phân công</Badge>;
  return <Badge variant="warning">Thiếu {4 - count} vai trò</Badge>;
}

export function AssignmentGrid({ weekStartDate, onOpenDay }: Props) {
  const { isManager, role } = useAuth();
  const toast = useToast();
  const canEdit = isManager;
  const canCreate = canEditNewsletters(role);
  const settings = useSettings();
  const durationMin = settings.newsletter?.durationMin ?? 60;
  const newsletters = useCollection('newsletters');
  const tasks = useCollection('newsletterTasks');
  const types = useCollection('newsletterTypes');
  const staff = useCollection('staff');
  const busySlots = useCollection('busySlots');
  const matches = useCollection('matches');
  const assignments = useCollection('assignments');
  const shiftMinutes = settings.newsletter?.shiftMinutes;
  const adBrands = useCollection('adBrands');
  const nlAds = useCollection('newsletterAdBrands');
  const [params, setParams] = useSearchParams();
  const adFilter = params.get('ad') ?? '';
  const canEditAds = isManagerRole(role);
  const setAdFilter = (v: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v) next.set('ad', v);
        else next.delete('ad');
        return next;
      },
      { replace: true },
    );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkKind, setBulkKind] = useState<NewsletterTaskKind>('script');
  const [bulkStaff, setBulkStaff] = useState('');

  const days = useMemo(() => weekDays(weekStartDate), [weekStartDate]);
  const ensuredWeek = useRef<string | null>(null);
  useEffect(() => {
    if (!canCreate || ensuredWeek.current === weekStartDate) return;
    ensuredWeek.current = weekStartDate;
    void ensureDays(days);
  }, [canCreate, weekStartDate, days]);
  useEffect(() => setSelected(new Set()), [weekStartDate]);

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s.displayName])), [staff]);
  const typeMap = useMemo(() => new Map(types.map((t) => [t.id, t.name])), [types]);
  const options = useMemo(() => staff.filter((s) => s.status !== 'left'), [staff]);
  const rows = useMemo(() => {
    const set = new Set(days);
    return newsletters
      .filter((n) => set.has(n.date))
      .filter((n) => {
        if (!adFilter) return true;
        const mine = brandsFor('newsletter', n.id, nlAds, adBrands);
        return adFilter === 'any' ? mine.length > 0 : mine.some((b) => b.id === adFilter);
      })
      .sort(byTime);
  }, [newsletters, days, adFilter, nlAds, adBrands]);
  const rowIds = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const selectedIds = useMemo(() => [...selected].filter((id) => rowIds.has(id)), [selected, rowIds]);
  useEffect(() => {
    if (selectedIds.length !== selected.size) setSelected(new Set(selectedIds));
  }, [selectedIds, selected]);
  const tasksByNl = useMemo<TasksByNl>(() => {
    const m: TasksByNl = new Map();
    for (const t of tasks) {
      const l = m.get(t.newsletterId);
      if (l) l.push(t);
      else m.set(t.newsletterId, [t]);
    }
    return m;
  }, [tasks]);

  const issuesFor = useMemo(() => {
    const m = new Map<string, string>();
    const memo = new Map<string, string>();
    for (const n of rows) {
      const interval = newsletterInterval(n, durationMin);
      for (const t of tasksByNl.get(n.id) ?? []) {
        if (!t.staffId) continue;
        const key = `${n.id}|${t.kind}|${t.staffId}`;
        let msg = memo.get(key);
        if (msg === undefined) {
          msg = checkStaffSlot({ staffId: t.staffId, interval, newsletter: n, busySlots, newsletters, tasks, excludeId: n.id, durationMin, matches, assignments, maxParallelMatches: settings.maxParallelMatches, shiftMinutes })
            .map((i) => i.message)
            .join('; ');
          memo.set(key, msg);
        }
        if (msg) m.set(t.id, msg);
      }
    }
    return m;
  }, [rows, tasksByNl, busySlots, newsletters, tasks, durationMin, matches, assignments, settings.maxParallelMatches, shiftMinutes]);

  const emptyDays = useMemo(() => {
    const have = new Set(rows.map((r) => r.date));
    return days.filter((d) => !have.has(d)).length;
  }, [rows, days]);

  const toggle = (id: string) =>
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allChecked = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(rows.map((r) => r.id)));

  const applyBulk = () => {
    const target = bulkStaff || null;
    const picked = rows.filter((r) => selectedIds.includes(r.id));
    let changed = 0;
    for (const n of picked) if (setTaskStaff(n.id, bulkKind, target, tasksByNl.get(n.id)?.find((t) => t.kind === bulkKind))) changed += 1;
    if (changed === 0) toast.info('Không có thay đổi');
    else if (target === null) toast.success(`Đã bỏ phân công ${changed} dòng`);
    else toast.success(`Đã phân công ${changed} bản tin`);
    setSelected(new Set());
  };

  const cell = (n: Newsletter, kind: NewsletterTaskKind) => {
    const task = tasksByNl.get(n.id)?.find((t) => t.kind === kind);
    const published = n.status === 'published';
    const missing = !task?.staffId && !published;
    const name = task?.staffId ? staffMap.get(task.staffId) : undefined;
    if (!canEdit)
      return <span className={cn('text-xs', missing ? 'font-medium text-danger' : name ? '' : 'text-fg-muted')}>{name ?? (missing ? 'Thiếu' : '—')}</span>;
    const warn = task ? issuesFor.get(task.id) : undefined;
    return (
      <div className="flex min-w-[120px] items-center gap-1">
        <select
          aria-label={`Người ${TASK_LABEL[kind]} – ${n.time} ${formatVN(fromLocalInput(n.date, n.time), 'EEEE')} ${n.date}`}
          className={cn('field h-7 w-full px-1 text-xs', missing && 'border-danger bg-red-50')}
          value={task?.staffId ?? ''}
          onChange={(e) => setTaskStaff(n.id, kind, e.target.value || null, task)}
        >
          <option value="">{STAFF_NONE_LABEL}</option>
          {options.map((s) => (
            <option key={s.id} value={s.id}>
              {s.displayName}
            </option>
          ))}
        </select>
        {missing && <span className="text-[10px] font-medium text-danger">Thiếu</span>}
        {warn && (
          <span title={warn} role="img" aria-label={`Cảnh báo: ${warn}`} className="text-warning">
            <AlertTriangle size={14} />
          </span>
        )}
      </div>
    );
  };

  return (
    <div data-testid="assignment-grid" className="space-y-2">
      {emptyDays > 0 && !canCreate && (
        <p className="text-xs text-fg-muted">Có {emptyDays} ngày trong tuần chưa có bản tin (chỉ người có quyền chỉnh sửa mới tạo được).</p>
      )}
      <div className="flex items-center gap-2 text-xs">
        <label htmlFor="ad-filter" className="text-fg-muted">
          Quảng cáo
        </label>
        <select id="ad-filter" aria-label="Lọc quảng cáo" className="field h-8 w-48 text-xs" value={adFilter} onChange={(e) => setAdFilter(e.target.value)}>
          <option value="">Tất cả</option>
          <option value="any">Có quảng cáo</option>
          {adBrands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      {canEdit && selectedIds.length > 0 && (
        <div data-testid="bulk-bar" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2 text-sm">
          <b>Đã chọn {selectedIds.length} bản tin</b>
          <select aria-label="Vai trò" className="field h-8 w-40 text-xs" value={bulkKind} onChange={(e) => setBulkKind(e.target.value as NewsletterTaskKind)}>
            {NEWSLETTER_TASK_KINDS.map((k) => (
              <option key={k} value={k}>
                {TASK_LABEL[k]}
              </option>
            ))}
          </select>
          <select aria-label="Người phụ trách" className="field h-8 w-48 text-xs" value={bulkStaff} onChange={(e) => setBulkStaff(e.target.value)}>
            <option value="">{STAFF_NONE_LABEL}</option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName}
              </option>
            ))}
          </select>
          <Button size="sm" onClick={applyBulk}>
            Áp dụng
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Bỏ chọn
          </Button>
        </div>
      )}
      {!rows.length ? (
        <p className="text-sm text-fg-muted">Chưa có bản tin nào trong tuần này.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-fg-muted">
                {canEdit && (
                  <th scope="col" className="px-2 py-2">
                    <input type="checkbox" aria-label="Chọn tất cả" checked={allChecked} onChange={toggleAll} />
                  </th>
                )}
                {['Ngày', 'Thứ', 'Giờ', 'Loại bản tin', 'Tiêu đề', 'Trạng thái', 'Quảng cáo', 'Phụ trách'].map((h) => (
                  <th key={h} scope="col" className="px-2 py-2">{h}</th>
                ))}
                {NEWSLETTER_TASK_KINDS.map((k) => (
                  <th key={k} scope="col" className="px-2 py-2">{TASK_LABEL[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => {
                const at = fromLocalInput(n.date, n.time);
                return (
                  <tr key={n.id} data-testid="assignment-row" className="border-b border-border last:border-0">
                    {canEdit && (
                      <td className="px-2 py-1">
                        <Checkbox aria-label={`Chọn bản tin ${n.time} ${formatVN(at, 'EEEE')} ${n.date}`} checked={selected.has(n.id)} onChange={() => toggle(n.id)} />
                      </td>
                    )}
                    <td className="whitespace-nowrap px-2 py-1">
                      <button type="button" className="hover:underline" onClick={() => onOpenDay(n.date)}>
                        {formatVN(at, 'dd/MM/yyyy')}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-2 py-1">{formatVN(at, 'EEEE')}</td>
                    <td className="whitespace-nowrap px-2 py-1">{n.time}</td>
                    <td className="px-2 py-1">{n.typeId ? (typeMap.get(n.typeId) ?? '—') : '—'}</td>
                    <td className="px-2 py-1">
                      <button type="button" className="text-left hover:underline" onClick={() => onOpenDay(n.date)}>
                        {n.title || '—'}
                      </button>
                    </td>
                    <td className="px-2 py-1">
                      <Badge variant={n.status === 'published' ? 'success' : 'default'}>{n.status === 'published' ? 'Đã public' : 'Nháp'}</Badge>
                    </td>
                    <td className="min-w-[160px] px-2 py-1">
                      {canEditAds ? (
                        <AdBrandSelect brands={adBrands} value={brandsFor('newsletter', n.id, nlAds, adBrands).map((b) => b.id)} onChange={(ids) => setBrands('newsletter', n.id, ids)} manageHref="/admin/catalog?tab=adBrands" />
                      ) : (
                        <AdBadges brands={brandsFor('newsletter', n.id, nlAds, adBrands)} max={2} />
                      )}
                    </td>
                    <td className="px-2 py-1">
                      <OwnerBadge count={assignedCount(tasksByNl.get(n.id))} published={n.status === 'published'} />
                    </td>
                    {NEWSLETTER_TASK_KINDS.map((k) => (
                      <td key={k} className="px-1 py-1">{cell(n, k)}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
