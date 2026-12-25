import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  List,
  Plus,
  Printer,
  Table2,
  Trash2,
  Tv,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '@/auth';
import { DateRangeNav, FilterBar, SearchInput } from '@/components/shared';
import { Button, Input, Menu, PageHeader, Tabs, useConfirm, useToast } from '@/components/ui';
import { useCollection } from '@/data';
import { setBrands } from '@/features/ads';
import { SyncNowButton } from '@/features/scheduleSync';
import { downloadText, exportCSV, exportXLSX } from '@/lib/csv';
import { fromLocalInput, localDateStr, weekStart } from '@/lib/time';
import type { ID, Match, MatchStatus } from '@/types';
import { MATCH_STATUS_LABEL } from '@/types';
import { BulkAdsModal, BulkAssignModal, BulkPickModal } from './components/BulkAssignModal';
import { MatchDetailDrawer } from './components/MatchDetailDrawer';
import { MatchFormModal } from './components/MatchFormModal';
import { MultiFilter } from './components/MultiFilter';
import { MatchAgendaView, MatchMonthView, MatchTableView, MatchWeekView, scopeLabel } from './components/views';
import { addMonths, applyFilters, monthOf, useMatchFilters, type FlagFilter, type ViewMode } from './lib/filters';
import { deleteMatches, updateMatch } from './lib/ops';
import { buildICS, buildSheetRows, norm, SHEET_COLUMNS, sheetStageName } from './lib/pure';
import { useMatchData } from './lib/useMatchData';
import { useMatchAds } from './lib/useMatchAds';

const FLAG_LABEL: Record<FlagFilter, string> = { unassigned: 'Chưa phân công', understaffed: 'Thiếu người', conflict: 'Có xung đột', overridden: 'Đã ghi đè' };

export default function MatchesPage() {
  const { can, isManager } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { filters, setParams, setScope, searchParams } = useMatchFilters();
  const { matches, meta, lookups, sports, competitions, stages, channels, staff } = useMatchData();
  const seasons = useCollection('seasons');
  const ads = useMatchAds();

  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [lastClicked, setLastClicked] = useState<ID | null>(null);
  const [form, setForm] = useState<{ open: boolean; match?: Match | null; clone?: Match | null }>({ open: false });
  const [bulk, setBulk] = useState<null | 'assign' | 'channel' | 'status' | 'ads'>(null);
  const [search, setSearch] = useState(filters.q);
  const canEdit = can('editMatch');

  // debounce search → URL
  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => {
    const t = setTimeout(() => search !== filters.q && setParams({ q: search }), 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  // mobile: default to agenda
  useEffect(() => {
    if (!searchParams.get('view') && typeof window !== 'undefined' && window.innerWidth < 640) setParams({ view: 'agenda' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ?new=1 (Dashboard "Thêm trận") → open create form once, then drop the param
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    if (canEdit) setForm({ open: true });
    setParams({ new: null });
  }, [searchParams, canEdit, setParams]);

  const openId = searchParams.get('id');
  const openMatch = useCallback((m: Match) => setParams({ id: m.id }), [setParams]);

  const deps = useMemo(
    () => ({
      meta,
      competitions,
      stages,
      channelNames: new Map([...channels.values()].map((c) => [c.id, c.name])),
      staffNames: new Map([...staff.values()].map((s) => [s.id, `${s.displayName} ${s.fullName}`])),
      adBrandIdsByMatch: ads.idsByMatch,
    }),
    [meta, competitions, stages, channels, staff, ads.idsByMatch],
  );
  const filtered = useMemo(() => applyFilters(matches, filters, deps), [matches, filters, deps]);

  // drop selections that are no longer visible
  useEffect(() => {
    setSelected((s) => {
      const vis = new Set(filtered.map((m) => m.id));
      const next = new Set([...s].filter((id) => vis.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [filtered]);

  const selectedMatches = filtered.filter((m) => selected.has(m.id));

  const toggle = (id: ID, shift?: boolean) => {
    setSelected((s) => {
      const next = new Set(s);
      if (shift && lastClicked) {
        const a = filtered.findIndex((m) => m.id === lastClicked);
        const b = filtered.findIndex((m) => m.id === id);
        if (a >= 0 && b >= 0) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          const on = !s.has(id);
          for (let i = lo; i <= hi; i++) {
            if (on) next.add(filtered[i].id);
            else next.delete(filtered[i].id);
          }
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastClicked(id);
  };
  const toggleAll = () => setSelected((s) => (filtered.every((m) => s.has(m.id)) ? new Set() : new Set(filtered.map((m) => m.id))));

  // ---------- options ----------
  const sportOpts = [...sports.values()].filter((s) => s.isActive).sort((a, b) => a.sortOrder - b.sortOrder).map((s) => ({ value: s.id, label: s.name }));
  const compOpts = [...competitions.values()]
    .filter((c) => (c.isActive || filters.competition.includes(c.id)) && (!filters.sport.length || filters.sport.includes(c.sportId)))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => ({ value: c.id, label: c.shortName || c.name, color: c.primaryColor }));
  const stageOpts = useMemo(() => {
    const compIds = filters.competition.length ? filters.competition : null;
    const seasonIds = new Set(seasons.filter((s) => (!compIds || compIds.includes(s.competitionId)) && (s.isCurrent || compIds)).map((s) => s.id));
    const byName = new Map<string, string>();
    for (const st of [...stages.values()].filter((s) => seasonIds.has(s.seasonId)).sort((a, b) => a.sortOrder - b.sortOrder)) if (!byName.has(st.name)) byName.set(st.name, st.id);
    for (const id of filters.stage) if (stages.get(id) && ![...byName.values()].includes(id)) byName.set(stages.get(id)!.name, id);
    // rounds/groups that only exist as Sheet text: the text itself is the filter value
    const known = new Set([...byName.keys()].map(norm));
    const fromSheet = new Map<string, string>();
    for (const m of matches) {
      const name = sheetStageName(m);
      if (!name || known.has(norm(name)) || fromSheet.has(norm(name))) continue;
      if (!compIds || compIds.includes(m.competitionId) || filters.stage.includes(name)) fromSheet.set(norm(name), name);
    }
    const sheetNames = [...fromSheet.values()].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
    return [...[...byName.entries()].map(([label, value]) => ({ value, label })), ...sheetNames.map((name) => ({ value: name, label: name }))];
  }, [stages, seasons, matches, filters.competition, filters.stage]);
  const channelOpts = [...channels.values()].filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.id, label: c.name }));
  const staffOpts = [...staff.values()].filter((s) => s.status !== 'left').map((s) => ({ value: s.id, label: s.displayName, color: s.color }));
  const brandOpts = ads.brands.filter((b) => b.isActive || filters.brand.includes(b.id)).map((b) => ({ value: b.id, label: b.name }));
  const statusOpts = Object.entries(MATCH_STATUS_LABEL).map(([value, label]) => ({ value, label }));

  const activeFilterCount =
    filters.sport.length + filters.competition.length + filters.stage.length + filters.channel.length + filters.staff.length + filters.status.length + filters.flags.length + (filters.hotOnly ? 1 : 0) + (filters.showMissing ? 1 : 0) + (filters.exclOnly ? 1 : 0) + (filters.adsOnly ? 1 : 0) + filters.brand.length + (filters.q ? 1 : 0);

  // ---------- scope nav ----------
  const scope = filters.scope;
  const scopeNav = (() => {
    if (scope.kind === 'week') return <DateRangeNav value={scope.week} onChange={(w) => setScope({ kind: 'week', week: w })} />;
    if (scope.kind === 'month') {
      const cur = monthOf(localDateStr(new Date()));
      return (
        <div className="inline-flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-md border border-border bg-surface">
            <Button variant="ghost" size="sm" className="rounded-r-none" onClick={() => setScope({ kind: 'month', month: addMonths(scope.month, -1) })}>
              <ChevronLeft size={16} /> <span className="hidden sm:inline">Tháng trước</span>
            </Button>
            <Button variant="ghost" size="sm" className="rounded-none border-x border-border" onClick={() => setScope({ kind: 'month', month: cur })}>
              Tháng này
            </Button>
            <Button variant="ghost" size="sm" className="rounded-l-none" onClick={() => setScope({ kind: 'month', month: addMonths(scope.month, 1) })}>
              <span className="hidden sm:inline">Tháng sau</span> <ChevronRight size={16} />
            </Button>
          </div>
          <span className="text-sm font-medium">{scopeLabel(scope)}</span>
        </div>
      );
    }
    return (
      <div className="inline-flex items-center gap-2">
        <span className="text-sm font-medium">{scopeLabel(scope)}</span>
        <Button variant="outline" size="sm" onClick={() => setScope({ kind: 'week', week: weekStart(new Date()) })}>
          Về tuần này
        </Button>
      </div>
    );
  })();

  const setView = (v: ViewMode) => {
    const anchor = scope.kind === 'week' ? scope.week : scope.kind === 'month' ? `${scope.month}-01` : scope.kind === 'range' ? scope.from : localDateStr(new Date());
    if (v === 'week') setParams({ view: v, week: weekStart(anchor), month: null, from: null, to: null, all: null });
    else if (v === 'month') setParams({ view: v, month: monthOf(anchor), week: null, from: null, to: null, all: null });
    else setParams({ view: v === 'table' ? null : v });
  };

  // ---------- actions ----------
  const quickEdit = (m: Match, patch: { time?: string; channelIds?: ID[] }) => {
    if (!canEdit) return;
    if (patch.time) {
      const { conflicts } = updateMatch(m.id, { startAt: fromLocalInput(localDateStr(m.startAt), patch.time) });
      if (conflicts) toast.warning('Đã đổi giờ — có xung đột lịch', 'Đã thông báo người phụ trách');
      else toast.success('Đã đổi giờ trận');
    }
    if (patch.channelIds) {
      updateMatch(m.id, { channelIds: patch.channelIds });
      toast.success('Đã đổi kênh');
    }
  };

  const bulkDelete = async () => {
    const n = selectedMatches.length;
    if (!n) return;
    const ok = await confirm({
      title: `Xóa ${n} trận?`,
      message: 'Các phân công và đầu việc liên quan cũng sẽ bị xóa. Người phụ trách sẽ được thông báo.',
      danger: true,
      confirmText: `Xóa ${n} trận`,
    });
    if (!ok) return;
    deleteMatches(selectedMatches.map((m) => m.id));
    setSelected(new Set());
    toast.success(`Đã xóa ${n} trận`);
  };

  const bulkStatus = (status: MatchStatus) => {
    for (const m of selectedMatches) updateMatch(m.id, { status });
    toast.success(`Đã đổi trạng thái ${selectedMatches.length} trận → ${MATCH_STATUS_LABEL[status]}`);
  };
  const bulkChannel = (ids: ID[], mode: 'replace' | 'add') => {
    for (const m of selectedMatches) updateMatch(m.id, { channelIds: mode === 'replace' ? ids : [...new Set([...m.channelIds, ...ids])] });
    toast.success(`Đã đổi kênh ${selectedMatches.length} trận`);
  };

  const bulkAds = (ids: ID[], mode: 'add' | 'replace' | 'remove') => {
    for (const m of selectedMatches) {
      const cur = ads.idsByMatch.get(m.id) ?? [];
      const next = mode === 'replace' ? ids : mode === 'add' ? [...new Set([...cur, ...ids])] : cur.filter((x) => !ids.includes(x));
      setBrands('match', m.id, next);
    }
    toast.success(`Đã cập nhật quảng cáo cho ${selectedMatches.length} trận`);
  };

  const exportList = selectedMatches.length ? selectedMatches : filtered;
  const fileBase = `lich-thi-dau-${scope.kind === 'week' ? scope.week : scope.kind === 'month' ? scope.month : localDateStr(new Date())}`;
  const doExport = (kind: 'xlsx' | 'csv' | 'ics') => {
    if (!exportList.length) return toast.warning('Không có trận để xuất');
    if (kind === 'ics') {
      downloadText(buildICS(exportList, lookups), `${fileBase}.ics`, 'text/calendar;charset=utf-8');
    } else {
      const rows = buildSheetRows(exportList, exportLookups);
      if (kind === 'xlsx') exportXLSX(rows, fileBase, 'Lịch thi đấu');
      else exportCSV(rows, fileBase, [...SHEET_COLUMNS]);
    }
    toast.success(`Đã xuất ${exportList.length} trận`);
  };

  const viewItems = [
    { value: 'table' as const, label: 'Bảng', icon: <Table2 size={14} /> },
    { value: 'week' as const, label: 'Tuần', icon: <CalendarRange size={14} /> },
    { value: 'month' as const, label: 'Tháng', icon: <CalendarDays size={14} /> },
    { value: 'agenda' as const, label: 'Theo ngày', icon: <List size={14} /> },
  ];

  const exportLookups = useMemo(() => ({ ...lookups, adBrandsByMatch: ads.byMatch }), [lookups, ads.byMatch]);
  const viewProps = { matches: filtered, meta, lookups, onOpen: openMatch, adsByMatch: ads.byMatch };

  return (
    <div>
      <PageHeader
        title="Lịch thi đấu"
        description={`${filtered.length} trận${activeFilterCount ? ' (đã lọc)' : ''}`}
        actions={
          <>
            <Menu
              trigger={
                <Button variant="outline" icon={<Download size={15} />}>
                  Xuất{selectedMatches.length ? ` (${selectedMatches.length})` : ''}
                </Button>
              }
              items={[
                { label: 'Excel (.xlsx) – định dạng Sheet', icon: <FileSpreadsheet size={15} />, onClick: () => doExport('xlsx') },
                { label: 'CSV – định dạng Sheet', icon: <FileSpreadsheet size={15} />, onClick: () => doExport('csv') },
                { label: 'Lịch (.ics) – Google Calendar', icon: <CalendarDays size={15} />, onClick: () => doExport('ics') },
                'divider',
                { label: 'In / Lưu PDF', icon: <Printer size={15} />, onClick: () => window.print() },
              ]}
            />
            {can('import') && (
              <Link to="/matches/import">
                <Button variant="outline" icon={<Upload size={15} />}>
                  Import
                </Button>
              </Link>
            )}
            {canEdit && (
              <Button icon={<Plus size={15} />} onClick={() => setForm({ open: true })}>
                Thêm trận
              </Button>
            )}
            {isManager && <SyncNowButton />}
          </>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <Tabs variant="pills" items={viewItems} value={filters.view} onChange={setView} />
          {scopeNav}
        </div>
      </PageHeader>

      <FilterBar
        className="print:hidden"
        actions={
          activeFilterCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              icon={<X size={14} />}
              onClick={() => {
                setSearch('');
                setParams({ q: null, sport: null, competition: null, stage: null, channel: null, staff: null, status: null, filter: null, hot: null, missing: null, excl: null, ads: null, brand: null });
              }}
            >
              Xóa lọc ({activeFilterCount})
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-muted">Tìm kiếm</span>
          <SearchInput value={search} onChange={setSearch} placeholder="Trận, giải, người, kênh…" className="w-56" />
        </div>
        {filters.view === 'table' || filters.view === 'agenda' ? (
          <div className="flex items-end gap-1">
            <Input
              label="Từ ngày"
              type="date"
              value={scope.kind === 'range' ? scope.from : ''}
              onChange={(e) =>
                e.target.value && setScope({ kind: 'range', from: e.target.value, to: scope.kind === 'range' && scope.to >= e.target.value ? scope.to : e.target.value })
              }
              className="w-36"
            />
            <Input
              label="Đến ngày"
              type="date"
              value={scope.kind === 'range' ? scope.to : ''}
              onChange={(e) =>
                e.target.value && setScope({ kind: 'range', from: scope.kind === 'range' && scope.from <= e.target.value ? scope.from : e.target.value, to: e.target.value })
              }
              className="w-36"
            />
            {scope.kind !== 'all' && (
              <Button variant="ghost" size="sm" onClick={() => setScope({ kind: 'all' })} title="Bỏ giới hạn thời gian">
                Tất cả
              </Button>
            )}
          </div>
        ) : null}
        <label className="flex cursor-pointer items-center gap-1.5 self-end pb-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={filters.hotOnly} onChange={(e) => setParams({ hot: e.target.checked ? '1' : null })} />
          Chỉ trận HOT
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 self-end pb-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={filters.exclOnly} onChange={(e) => setParams({ excl: e.target.checked ? '1' : null })} />
          Chỉ trận độc quyền
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 self-end pb-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={filters.adsOnly} onChange={(e) => setParams({ ads: e.target.checked ? '1' : null })} />
          Có quảng cáo
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 self-end pb-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={filters.showMissing} onChange={(e) => setParams({ missing: e.target.checked ? '1' : null })} />
          Hiện trận đã xóa khỏi Sheet
        </label>
        <MultiFilter label="Nhãn hàng" options={brandOpts} value={filters.brand} onChange={(v) => setParams({ brand: v })} />
        <MultiFilter label="Môn" options={sportOpts} value={filters.sport} onChange={(v) => setParams({ sport: v })} />
        <MultiFilter label="Giải" options={compOpts} value={filters.competition} onChange={(v) => setParams({ competition: v })} />
        <MultiFilter label="Vòng/Bảng" options={stageOpts} value={filters.stage} onChange={(v) => setParams({ stage: v })} />
        <MultiFilter label="Kênh" options={channelOpts} value={filters.channel} onChange={(v) => setParams({ channel: v })} />
        <MultiFilter label="Phụ trách" options={staffOpts} value={filters.staff} onChange={(v) => setParams({ staff: v })} />
        <MultiFilter label="Trạng thái" options={statusOpts} value={filters.status} onChange={(v) => setParams({ status: v })} />
        <MultiFilter
          label="Cần chú ý"
          options={(Object.keys(FLAG_LABEL) as FlagFilter[]).map((k) => ({ value: k, label: FLAG_LABEL[k] }))}
          value={filters.flags}
          onChange={(v) => setParams({ filter: v })}
        />
      </FilterBar>

      {selectedMatches.length > 0 && (
        <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary-soft px-3 py-2 text-sm print:hidden">
          <b>Đã chọn {selectedMatches.length} trận</b>
          {can('assign') && (
            <Button size="sm" variant="outline" icon={<UserPlus size={14} />} onClick={() => setBulk('assign')}>
              Gán người
            </Button>
          )}
          {canEdit && (
            <>
              <Button size="sm" variant="outline" icon={<Tv size={14} />} onClick={() => setBulk('channel')}>
                Đổi kênh
              </Button>
              {isManager && (
                <Button size="sm" variant="outline" onClick={() => setBulk('ads')}>
                  Gán quảng cáo
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setBulk('status')}>
                Đổi trạng thái
              </Button>
              <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={bulkDelete}>
                Xóa
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
            Bỏ chọn
          </Button>
        </div>
      )}

      {filters.view === 'table' && (
        <MatchTableView {...viewProps} selected={selected} onToggle={toggle} onToggleAll={toggleAll} canEdit={canEdit} onQuickEdit={quickEdit} canAssign={can('assign')} adBrands={ads.brands} canManageAds={isManager} />
      )}
      {filters.view === 'week' && scope.kind === 'week' && <MatchWeekView {...viewProps} weekStart={scope.week} />}
      {filters.view === 'month' && scope.kind === 'month' && <MatchMonthView {...viewProps} month={scope.month} />}
      {filters.view === 'agenda' && <MatchAgendaView {...viewProps} />}

      <MatchFormModal
        open={form.open}
        match={form.match}
        cloneFrom={form.clone}
        onClose={() => setForm({ open: false })}
        onSaved={(m) => {
          if (!form.match) openMatch(m);
        }}
      />
      <MatchDetailDrawer
        matchId={openId}
        onClose={() => setParams({ id: null })}
        onEdit={(m) => setForm({ open: true, match: m })}
        onClone={(m) => {
          setParams({ id: null });
          setForm({ open: true, clone: m });
        }}
      />
      <BulkAssignModal open={bulk === 'assign'} onClose={() => setBulk(null)} matches={selectedMatches} />
      <BulkPickModal open={bulk === 'channel'} onClose={() => setBulk(null)} title={`Đổi kênh (${selectedMatches.length} trận)`} options={channelOpts} multi onSubmit={bulkChannel} />
      <BulkAdsModal open={bulk === 'ads'} onClose={() => setBulk(null)} count={selectedMatches.length} brands={ads.brands} onSubmit={bulkAds} />
      <BulkPickModal
        open={bulk === 'status'}
        onClose={() => setBulk(null)}
        title={`Đổi trạng thái (${selectedMatches.length} trận)`}
        options={statusOpts}
        onSubmit={(v) => bulkStatus(v[0] as MatchStatus)}
        extra="Hoãn / Hủy sẽ gửi thông báo cho người phụ trách."
      />
    </div>
  );
}
