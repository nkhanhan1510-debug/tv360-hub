import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, UserX } from 'lucide-react';
import { CompetitionAvatar, ConflictBadge, StaffAvatar } from '@/components/shared';
import { useCollection } from '@/data';
import { isHot, MATCH_ROLE_DEFS, missingRoles, resolveMatchRoles } from '@/features/highlights';
import { indexMergeCandidates } from '@/features/scheduleSync';
import { Badge, EmptyState, Table, TBody, TD, TH, THead, Tooltip, TR } from '@/components/ui';
import { cn } from '@/lib/cn';
import { addDaysStr, formatVN, localDateStr, dutyDateStr, nightLabel, weekdayVN, weekDays, weekStart } from '@/lib/time';
import { AdBadges, AdBrandSelect, ExclusiveBadge, setBrands } from '@/features/ads';
import { LiveScoreBadge } from '@/features/liveScores';
import type { AdBrand, ID, Match } from '@/types';
import { MATCH_STATUS_LABEL } from '@/types';
import { addMonths, monthStartStr, type DateScope } from '../lib/filters';
import { HotBadge } from './HotBadge';
import { RoleCell } from './RoleCell';
import { EMPTY_META, type MatchMeta } from '../lib/useMatchData';
import { stageNameOf, type SheetLookups } from '../lib/pure';
import { MatchTitle } from '@/features/teamLogos';

export interface ViewProps {
  matches: Match[];
  meta: Map<ID, MatchMeta>;
  lookups: SheetLookups;
  onOpen: (m: Match) => void;
  /** ad brands per match (optional) */
  adsByMatch?: Map<ID, AdBrand[]>;
}

/** HOT first, then by start time. */
const byHotThenTime = (a: Match, b: Match) => Number(isHot(b)) - Number(isHot(a)) || a.startAt.localeCompare(b.startAt);

const metaOf = (meta: Map<ID, MatchMeta>, id: ID) => meta.get(id) ?? EMPTY_META;

/** Night label + time cell. */
function TimeCell({ m }: { m: Match }) {
  const night = nightLabel(m.startAt);
  return (
    <div className="whitespace-nowrap">
      <span className="font-semibold tabular-nums">{formatVN(m.startAt, 'HH:mm')}</span>
      {night && <div className="text-[10px] leading-tight text-warning">{night}</div>}
    </div>
  );
}

/** "Phụ trách" cell: warns only when the match has no main person. */
function StaffCell({ meta, hasMain }: { meta: MatchMeta; hasMain: boolean }) {
  if (!hasMain)
    return (
      <Badge variant="warning">
        <UserX size={11} /> Chưa phân công
      </Badge>
    );
  return (
    <div className="flex flex-wrap items-center gap-1">
      {meta.staffIds.map((id) => (
        <StaffAvatar key={id} staffId={id} size="xs" showName />
      ))}
    </div>
  );
}

// ---------- Table view ----------
export interface TableViewProps extends ViewProps {
  selected: Set<ID>;
  onToggle: (id: ID, shift?: boolean) => void;
  onToggleAll: () => void;
  canEdit: boolean;
  onQuickEdit: (m: Match, patch: { time?: string; channelIds?: ID[] }) => void;
  /** can assign staff inline (admin/manager); viewers get read-only cells */
  canAssign?: boolean;
  /** all ad brands (for the picker) */
  adBrands?: AdBrand[];
  /** manager/admin: edit brands + add TVC links */
  canManageAds?: boolean;
  /** fixed clock for status derivation (tests) */
  now?: number;
}

/** Small grey hint with the (read-only) staff text from the Sheet. */
function sheetHint(m: Match): string {
  const meta = m.sheetMeta;
  if (!meta) return '';
  const vals = Object.entries(meta)
    .filter(([k]) => /^(đầu mối|thiết kế|phối hợp)/i.test(k.trim()))
    .map(([, v]) => v.trim())
    .filter(Boolean);
  return [...new Set(vals)].join(' · ');
}

export function MatchTableView({ matches, meta, lookups, onOpen, selected, onToggle, onToggleAll, canEdit, onQuickEdit, canAssign = false, adsByMatch, adBrands = [], canManageAds = false }: TableViewProps) {
  const roleRows = useCollection('assignmentRoles');
  const staffRows = useCollection('staff');
  const allMatches = useCollection('matches');
  const mergeIndex = useMemo(() => indexMergeCandidates(allMatches), [allMatches]);
  const hlRoles = useMemo(() => {
    const resolved = resolveMatchRoles(roleRows);
    return MATCH_ROLE_DEFS.map((d) => ({ code: d.code, name: d.name, role: resolved[d.code] }));
  }, [roleRows]);
  const activeStaff = useMemo(() => staffRows.filter((x) => x.status !== 'left').sort((a, b) => a.displayName.localeCompare(b.displayName)), [staffRows]);
  const [editing, setEditing] = useState<{ id: ID; field: 'time' | 'channel' } | null>(null);
  const allChannels = useMemo(() => [...lookups.channels.values()].filter((c) => c.isActive !== false).sort((a, b) => a.sortOrder - b.sortOrder), [lookups.channels]);

  if (!matches.length) return <EmptyState title="Không có trận nào" description="Thử đổi bộ lọc hoặc khoảng thời gian." />;

  return (
    <>
      <Table wrapperClassName="max-h-[70vh] overflow-y-auto">
      <THead>
        <TR>
          <TH className="w-8">
            <input
              type="checkbox"
              aria-label="Chọn tất cả"
              className="h-4 w-4 cursor-pointer accent-[rgb(var(--primary))]"
              checked={matches.length > 0 && matches.every((m) => selected.has(m.id))}
              onChange={onToggleAll}
            />
          </TH>
          <TH>Ngày</TH>
          <TH>Thứ</TH>
          <TH>Giải</TH>
          <TH className="whitespace-nowrap">Vòng/Bảng</TH>
          <TH>Trận</TH>
          <TH>Giờ</TH>
          <TH>Phụ trách</TH>
          <TH>Kênh</TH>
          <TH>Quảng cáo</TH>
          {hlRoles.map((r) => (
            <TH key={r.code}>{r.role?.name ?? r.name}</TH>
          ))}
        </TR>
      </THead>
      <TBody>
        {matches.map((m) => {
          const mt = metaOf(meta, m.id);
          const isEditTime = editing?.id === m.id && editing.field === 'time';
          const isEditCh = editing?.id === m.id && editing.field === 'channel';
          const hot = isHot(m);
          const matchAssignments = mt.assignments;
          const missing = missingRoles(m, mt.assignments, roleRows);
          const hasMain = missing.length === 0;
          const hint = sheetHint(m);
          const timeLocked = m.source === 'sheet';
          return (
            <TR
              key={m.id}
              data-hot={hot ? 'true' : undefined}
              selected={selected.has(m.id)}
              className={cn(m.status === 'cancelled' && 'opacity-50', hot && 'hot-row border-l-4 border-yellow-400 bg-yellow-50 dark:bg-yellow-400/10')}
            >
              <TD>
                <input
                  type="checkbox"
                  aria-label={`Chọn ${m.title}`}
                  className="h-4 w-4 cursor-pointer accent-[rgb(var(--primary))]"
                  checked={selected.has(m.id)}
                  onChange={(e) => onToggle(m.id, (e.nativeEvent as MouseEvent).shiftKey)}
                />
              </TD>
              <TD className="whitespace-nowrap tabular-nums">{formatVN(m.startAt, 'dd/MM')}
                {m.sheetMeta?.dateInferred && (
                  <div className="text-[10px] leading-tight text-warning" title="Ngày được suy luận từ dòng trước">
                    ⚠ ngày suy luận
                  </div>
                )}
              </TD>
              <TD className="text-fg-muted">{weekdayVN(m.startAt)}</TD>
              <TD>
                <div className="flex items-center gap-1.5">
                  {lookups.competitions.get(m.competitionId) && <CompetitionAvatar competition={lookups.competitions.get(m.competitionId)!} size="xs" />}
                  <span className="text-xs">{lookups.competitions.get(m.competitionId)?.shortName || lookups.competitions.get(m.competitionId)?.name || '—'}</span>
                </div>
              </TD>
              <TD className="whitespace-nowrap text-fg-muted">{stageNameOf(m, lookups.stages) || '—'}</TD>
              <TD className="min-w-[180px]">
                <button className="text-left font-medium hover:text-primary hover:underline" onClick={() => onOpen(m)}>
                  <MatchTitle match={m} />
                </button>
                <LiveScoreBadge match={m} className="ml-1.5" />
                {hot && <HotBadge className="ml-1.5" />}
                {m.isExclusive && <ExclusiveBadge className="ml-1.5" />}
                {hot && missing.length > 0 && (
                  <span role="alert" className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-danger">
                    <AlertTriangle size={11} /> Thiếu người phụ trách chính
                  </span>
                )}
                {mergeIndex.has(m.id) && (
                  <span className="ml-1.5 text-[10px] font-medium text-warning" title="Có trận đã biến mất khỏi Sheet với tên gần giống">
                    ⇄ có thể trùng
                  </span>
                )}
                {m.sheetMissingAt && <span className="ml-1.5 text-[10px] text-fg-muted">(đã xóa khỏi Sheet)</span>}
                {hint && <div className="text-[10px] text-fg-muted" title="Nhân sự theo Sheet (chỉ đọc)">Sheet: {hint}</div>}
                {mt.hasConflict || mt.level !== 'ok' ? <ConflictBadge className="ml-1.5" level={mt.level} issues={mt.assignments.flatMap((a) => a.conflictDetails ?? [])} compact /> : null}
              </TD>
              <TD>
                {isEditTime && canEdit && !timeLocked ? (
                  <input
                    type="time"
                    autoFocus
                    defaultValue={formatVN(m.startAt, 'HH:mm')}
                    className="field h-7 w-24 px-1 text-xs"
                    onBlur={(e) => {
                      setEditing(null);
                      if (e.target.value && e.target.value !== formatVN(m.startAt, 'HH:mm')) onQuickEdit(m, { time: e.target.value });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditing(null);
                    }}
                  />
                ) : (
                  <button className={cn('text-left', canEdit && !timeLocked && 'hover:underline')} disabled={timeLocked} onClick={() => canEdit && !timeLocked && setEditing({ id: m.id, field: 'time' })} title={timeLocked ? 'Sửa giờ trong Google Sheet' : canEdit ? 'Sửa nhanh giờ' : undefined}>
                    <TimeCell m={m} />
                  </button>
                )}
              </TD>
              <TD className="min-w-[140px]">
                <StaffCell meta={mt} hasMain={hasMain} />
              </TD>
              <TD className="min-w-[120px]">
                {isEditCh && canEdit ? (
                  <select
                    autoFocus
                    multiple
                    size={Math.min(6, allChannels.length)}
                    defaultValue={m.channelIds}
                    className="field h-auto w-36 text-xs"
                    onBlur={(e) => {
                      setEditing(null);
                      const vals = [...e.target.selectedOptions].map((o) => o.value);
                      if (vals.join() !== m.channelIds.join()) onQuickEdit(m, { channelIds: vals });
                    }}
                  >
                    {allChannels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button className={cn('flex flex-wrap gap-1 text-left', canEdit && 'hover:underline')} onClick={() => canEdit && setEditing({ id: m.id, field: 'channel' })}>
                    {m.channelIds.length ? m.channelIds.map((id) => <Badge key={id}>{lookups.channels.get(id)?.name ?? '?'}</Badge>) : <span className="text-fg-muted">—</span>}
                  </button>
                )}
              </TD>
              <TD className="min-w-[150px]">
                <div className="flex flex-col items-start gap-1">
                  {canManageAds && (
                    <AdBrandSelect
                      brands={adBrands}
                      value={(adsByMatch?.get(m.id) ?? []).map((b) => b.id)}
                      onChange={(ids) => setBrands('match', m.id, ids)}
                      manageHref="/admin/catalog?tab=adBrands"
                    />
                  )}
                  <AdBadges brands={adsByMatch?.get(m.id) ?? []} max={2} />
                  {!canManageAds && !adsByMatch?.get(m.id)?.length && <span className="text-fg-muted">—</span>}
                </div>
              </TD>
              {hlRoles.map((r) => (
                <TD key={r.code}>
                  {r.role ? (
                    <RoleCell
                      match={m}
                      role={r.role}
                      assignments={matchAssignments}
                      staff={activeStaff}
                      canAssign={canAssign}
                      missing={r.code === 'main' && missing.includes('main')}
                    />
                  ) : (
                    <span className="text-fg-muted">—</span>
                  )}
                </TD>
              ))}
            </TR>
          );
        })}
      </TBody>
      </Table>
    </>
  );
}

// ---------- Match card (week / month / agenda) ----------
function MatchCard({ m, meta, lookups, onOpen, compact, brands }: { m: Match; meta: MatchMeta; lookups: SheetLookups; onOpen: (m: Match) => void; compact?: boolean; brands?: AdBrand[] }) {
  const comp = lookups.competitions.get(m.competitionId);
  const night = nightLabel(m.startAt);
  const color = comp?.primaryColor ?? '#9CA3AF';
  const hot = isHot(m);
  return (
    <div>
    <button
      onClick={() => onOpen(m)}
      className={cn(
        'w-full rounded-md border border-l-4 border-border bg-surface p-1.5 text-left transition-shadow hover:shadow-md',
        hot && 'border-l-yellow-400 bg-yellow-50 dark:bg-yellow-400/10',
        m.status === 'cancelled' && 'opacity-50 line-through',
      )}
      data-hot={hot ? 'true' : undefined}
      style={hot ? undefined : { borderLeftColor: color, backgroundColor: color + '0F' }}
      title={`${comp?.name ?? ''} · ${formatVN(m.startAt, 'HH:mm dd/MM')}${night ? ` · ${night}` : ''} · ${MATCH_STATUS_LABEL[m.status]}`}
    >
      <div className="flex items-center gap-1 text-[11px] font-semibold tabular-nums" style={{ color }}>
        {formatVN(m.startAt, 'HH:mm')}
        {night && <AlertTriangle size={10} className="text-warning" />}
        {!compact && comp && <span className="truncate font-normal text-fg-muted">{comp.shortName}</span>}
        {(meta.hasConflict || meta.level === 'error' || meta.level === 'blocked') && (
          <Tooltip content={meta.assignments.flatMap((a) => (a.conflictDetails ?? []).map((i) => i.message)).join('; ')}>
            <AlertTriangle size={11} className="text-danger" />
          </Tooltip>
        )}
      </div>
      <div className="truncate text-xs font-medium">
        {hot &&
          (compact ? (
            <span role="img" aria-label="HOT" className="mr-0.5">
              🔥
            </span>
          ) : (
            <HotBadge className="mr-1" />
          ))}
        <MatchTitle match={m} size="xs" />
        {m.isExclusive && <ExclusiveBadge className="ml-1" />}
      </div>
      <LiveScoreBadge match={m} className="mt-0.5" />
      <div className="mt-0.5 flex items-center gap-1">
        {meta.staffIds.length ? (
          meta.staffIds.map((id) => <StaffAvatar key={id} staffId={id} size="xs" />)
        ) : (
          <span className="text-[10px] text-warning">Chưa phân công</span>
        )}
        {!compact && m.channelIds[0] && <span className="ml-auto truncate text-[10px] text-fg-muted">{lookups.channels.get(m.channelIds[0])?.name}</span>}
      </div>
    </button>
    {!!brands?.length && <AdBadges brands={brands} className="mt-0.5" />}
    </div>
  );
}

// ---------- Week view ----------
export function MatchWeekView({ matches, meta, lookups, onOpen, adsByMatch, weekStart: ws }: ViewProps & { weekStart: string }) {
  const days = weekDays(ws);
  const today = localDateStr(new Date());
  const byDay = useMemo(() => {
    const map = new Map<string, Match[]>();
    for (const m of matches) {
      const d = dutyDateStr(m.startAt); // early-morning matches sit under the previous day's night shift
      (map.get(d) ?? map.set(d, []).get(d)!).push(m);
    }
    return map;
  }, [matches]);
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-7">
      {days.map((d) => {
        const list = (byDay.get(d) ?? []).sort(byHotThenTime);
        return (
          <div key={d} className={cn('min-h-[120px] rounded-lg border border-border bg-bg-muted/40 p-1.5', d === today && 'ring-1 ring-primary')}>
            <div className="mb-1.5 flex items-baseline justify-between px-0.5">
              <span className="text-xs font-semibold">{weekdayVN(d + 'T12:00:00+07:00')}</span>
              <span className={cn('text-xs tabular-nums', d === today ? 'font-bold text-primary' : 'text-fg-muted')}>{formatVN(d + 'T12:00:00+07:00', 'dd/MM')}</span>
            </div>
            <div className="space-y-1.5">
              {list.map((m) => (
                <MatchCard key={m.id} m={m} meta={metaOf(meta, m.id)} lookups={lookups} onOpen={onOpen} compact brands={adsByMatch?.get(m.id)} />
              ))}
              {!list.length && <div className="px-1 text-[11px] text-fg-muted">—</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- Month view ----------
export function MatchMonthView({ matches, meta, lookups, onOpen, adsByMatch, month }: ViewProps & { month: string }) {
  const first = monthStartStr(month);
  const start = weekStart(first);
  const nextMonth = monthStartStr(addMonths(month, 1));
  const cells: string[] = [];
  for (let d = start; d < nextMonth || cells.length % 7 !== 0; d = addDaysStr(d, 1)) {
    cells.push(d);
    if (cells.length > 42) break;
  }
  const today = localDateStr(new Date());
  const byDay = useMemo(() => {
    const map = new Map<string, Match[]>();
    for (const m of matches) {
      const d = localDateStr(m.startAt);
      (map.get(d) ?? map.set(d, []).get(d)!).push(m);
    }
    return map;
  }, [matches]);

  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[700px] grid-cols-7 gap-1">
        {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => (
          <div key={d} className="px-1 py-1 text-center text-xs font-semibold text-fg-muted">
            {d}
          </div>
        ))}
        {cells.map((d) => {
          const list = (byDay.get(d) ?? []).sort(byHotThenTime);
          const outside = d.slice(0, 7) !== month;
          return (
            <div
              key={d}
              className={cn('min-h-[92px] rounded-md border border-border p-1', outside ? 'bg-bg-muted/30 opacity-60' : 'bg-surface', d === today && 'ring-1 ring-primary')}
            >
              <div className={cn('mb-1 text-right text-[11px] tabular-nums', d === today ? 'font-bold text-primary' : 'text-fg-muted')}>{formatVN(d + 'T12:00:00+07:00', 'd/M')}</div>
              <div className="space-y-1">
                {list.slice(0, 3).map((m) => (
                  <MatchCard key={m.id} m={m} meta={metaOf(meta, m.id)} lookups={lookups} onOpen={onOpen} compact brands={adsByMatch?.get(m.id)} />
                ))}
                {list.length > 3 && <div className="px-1 text-[10px] text-fg-muted">+{list.length - 3} trận khác</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Agenda view ----------
export function MatchAgendaView({ matches, meta, lookups, onOpen, adsByMatch }: ViewProps) {
  const groups = useMemo(() => {
    const map = new Map<string, Match[]>();
    for (const m of [...matches].sort((a, b) => a.startAt.localeCompare(b.startAt))) {
      const d = localDateStr(m.startAt);
      (map.get(d) ?? map.set(d, []).get(d)!).push(m);
    }
    return [...map.entries()].map(([d, l]) => [d, l.sort(byHotThenTime)] as [string, Match[]]);
  }, [matches]);
  const todayRef = useRef<HTMLDivElement>(null);
  const today = localDateStr(new Date());
  useEffect(() => {
    todayRef.current?.scrollIntoView({ block: 'start' });
  }, [groups.length]);

  if (!groups.length) return <EmptyState title="Không có trận nào" />;
  return (
    <div className="space-y-4">
      {groups.map(([d, list]) => (
        <div key={d} ref={d === today ? todayRef : undefined}>
          <div className="sticky top-0 z-[1] -mx-1 mb-1.5 bg-bg/95 px-1 py-1 text-sm font-semibold backdrop-blur">
            {weekdayVN(d + 'T12:00:00+07:00')}, {formatVN(d + 'T12:00:00+07:00', 'dd/MM/yyyy')}
            <span className="ml-2 text-xs font-normal text-fg-muted">{list.length} trận</span>
          </div>
          <div className="space-y-1.5">
            {list.map((m) => (
              <MatchCard key={m.id} m={m} meta={metaOf(meta, m.id)} lookups={lookups} onOpen={onOpen} brands={adsByMatch?.get(m.id)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Scope label for the header. */
export function scopeLabel(scope: DateScope): string {
  switch (scope.kind) {
    case 'month':
      return `Tháng ${formatVN(monthStartStr(scope.month) + 'T12:00:00+07:00', 'MM/yyyy')}`;
    case 'range':
      return `${formatVN(scope.from + 'T12:00:00+07:00', 'dd/MM')} – ${formatVN(scope.to + 'T12:00:00+07:00', 'dd/MM/yyyy')}`;
    case 'all':
      return 'Tất cả thời gian';
    default:
      return '';
  }
}

export { MatchCard };
