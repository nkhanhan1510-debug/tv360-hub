import { MatchAdMarks } from '@/pages/board/MatchAdMarks';
import { Link } from 'react-router-dom';
import { Flame, Moon, Radio } from 'lucide-react';
import { Badge, EmptyState, Tooltip } from '@/components/ui';
import { CompetitionAvatar, CompetitionBadge, StaffAvatar, StatusBadge } from '@/components/shared';
import { HIGHLIGHT_STATUS_LABEL } from '@/features/highlights';
import { MATCH_ROLE_DEFS } from '@/features/highlights';
import { LINK_SLOT_TOTAL } from './lib/hotMatches';
import type { HotItem } from './lib/hotMatches';
import { cn } from '@/lib/cn';
import { dayRange, formatVN, isNightMatch, matchEnd, weekdayVN } from '@/lib/time';
import type { ActivityLog, Competition, ID, Match, Staff } from '@/types';
import type { StaffStat } from '@/pages/reports/aggregations';
import { actionLabel, entityLabel, isLive, logSubject } from './helpers';
import { MatchTitle } from '@/features/teamLogos';

// ---------- Match row ----------
export function MatchRow({
  match,
  staffIds,
  now,
  showDate,
  highlightStaffId,
}: {
  match: Match;
  staffIds: ID[];
  now: Date;
  showDate?: boolean;
  highlightStaffId?: ID;
}) {
  const live = isLive(match, now);
  const missing = Math.max(0, (match.requiredStaff || 1) - staffIds.length);
  return (
    <Link
      to={`/matches?id=${match.id}`}
      className={cn(
        'flex items-center gap-3 rounded-md border border-border px-3 py-2 transition-colors hover:bg-bg-muted',
        live && 'border-primary/40 bg-primary-soft/40',
      )}
    >
      <div className="w-14 shrink-0 text-center">
        <div className="text-sm font-semibold tabular-nums">{formatVN(match.startAt, 'HH:mm')}</div>
        <div className="text-[11px] text-fg-muted">{showDate ? `${weekdayVN(match.startAt)} ${formatVN(match.startAt, 'dd/MM')}` : formatVN(matchEnd(match), '→ HH:mm')}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <CompetitionBadge competitionId={match.competitionId} />
          {live && (
            <Badge variant="primary" solid className="animate-pulse">
              <Radio size={11} /> Đang diễn ra
            </Badge>
          )}
          {isNightMatch(match.startAt) && (
            <Tooltip content="Trận đêm (00:00–05:59)">
              <Moon size={13} className="text-fg-muted" />
            </Tooltip>
          )}
          {match.priority !== 'normal' && <StatusBadge kind="priority" status={match.priority} />}
        </div>
        <MatchTitle match={match} block className="mt-0.5 text-sm font-medium" />
        <MatchAdMarks match={match} className="mt-0.5" />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {staffIds.map((id) => (
          <span key={id} className={cn('rounded-full', highlightStaffId === id && 'ring-2 ring-primary ring-offset-1 ring-offset-surface')}>
            <StaffAvatar staffId={id} size="xs" />
          </span>
        ))}
        {missing > 0 && (
          <Badge variant={staffIds.length ? 'warning' : 'danger'}>{staffIds.length ? `Thiếu ${missing}` : 'Chưa phân công'}</Badge>
        )}
      </div>
    </Link>
  );
}

// ---------- HOT matches ----------
const ROLE_NAME: Record<string, string> = Object.fromEntries(MATCH_ROLE_DEFS.map((d) => [d.code, d.name]));

export function HotMatchList({ items, competitions }: { items: HotItem[]; competitions: Map<ID, Competition> }) {
  if (!items.length) return <EmptyState icon={<Flame size={28} strokeWidth={1.5} />} title="Không có trận HOT trong 3 ngày tới" />;
  return (
    <ul className="space-y-1.5">
      {items.map(({ match, status, missing, linkCount }) => {
        const comp = competitions.get(match.competitionId);
        return (
          <li key={match.id}>
            <Link
              to={`/matches?id=${match.id}`}
              className="flex items-center gap-3 rounded-md border border-border px-3 py-2 transition-colors hover:bg-bg-muted"
            >
              {comp && <CompetitionAvatar competition={comp} size="sm" />}
              <div className="w-14 shrink-0 text-center">
                <div className="text-sm font-semibold tabular-nums">{formatVN(match.startAt, 'HH:mm')}</div>
                <div className="text-[11px] text-fg-muted">{`${weekdayVN(match.startAt)} ${formatVN(match.startAt, 'dd/MM')}`}</div>
              </div>
              <div className="min-w-0 flex-1">
                <MatchTitle match={match} block className="text-sm font-medium" />
                <MatchAdMarks match={match} className="mt-0.5" />
                <div className="mt-0.5 flex flex-wrap items-center gap-1">
                  <Badge variant="outline">{HIGHLIGHT_STATUS_LABEL[status]}</Badge>
                  {missing.map((code) => (
                    <Badge key={code} variant="danger">
                      Thiếu {ROLE_NAME[code] ?? code}
                    </Badge>
                  ))}
                </div>
              </div>
              <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                Link {linkCount}/{LINK_SLOT_TOTAL}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Day timeline (24h strip) ----------
export function DayTimeline({
  day,
  matches,
  now,
  competitions,
}: {
  day: string;
  matches: Match[];
  now: Date;
  competitions: Map<ID, Competition>;
}) {
  const { start, end: dayEnd } = dayRange(day);
  // early-morning matches of the next day belong to this day's night shift: extend the timeline to 06:00 next morning
  const hours = matches.some((m) => new Date(m.startAt) >= dayEnd) ? 30 : 24;
  const end = new Date(start.getTime() + hours * 3_600_000);
  const span = end.getTime() - start.getTime();
  const pct = (d: Date | string) => Math.min(100, Math.max(0, ((new Date(d).getTime() - start.getTime()) / span) * 100));
  // greedy lanes so overlapping matches don't hide each other
  const lanes: number[] = [];
  const placed = matches.map((m) => {
    const s = new Date(m.startAt).getTime();
    const e = new Date(matchEnd(m)).getTime();
    let lane = lanes.findIndex((endT) => endT <= s);
    if (lane === -1) {
      lane = lanes.length;
      lanes.push(e);
    } else lanes[lane] = e;
    return { m, lane };
  });
  const laneCount = Math.max(1, lanes.length);
  const nowIn = now >= start && now < end;
  return (
    <div>
      <div className="relative rounded-md border border-border bg-bg-muted/50" style={{ height: laneCount * 26 + 8 }}>
        {(hours > 24 ? [0, 6, 12, 18, 24] : [0, 6, 12, 18]).map((h) => (
          <div key={h} className="absolute inset-y-0 border-l border-dashed border-border" style={{ left: `${(h / hours) * 100}%` }} />
        ))}
        <div className="absolute inset-y-0 left-0 bg-fg/5" style={{ width: `${(6 / hours) * 100}%` }} title="Khung giờ đêm 00:00–05:59" />
        {hours > 24 && <div className="absolute inset-y-0 bg-fg/5" style={{ left: `${(24 / hours) * 100}%`, width: `${(6 / hours) * 100}%` }} title="Rạng sáng hôm sau 00:00–05:59" />}
        {placed.map(({ m, lane }) => {
          const c = competitions.get(m.competitionId);
          const left = pct(m.startAt);
          const width = Math.max(1.2, pct(matchEnd(m)) - left);
          const live = isLive(m, now);
          return (
            <Link
              key={m.id}
              to={`/matches?id=${m.id}`}
              title={`${formatVN(m.startAt, 'HH:mm')} ${m.title}`}
              className={cn('absolute h-[22px] overflow-hidden truncate rounded px-1 text-[10px] font-medium leading-[22px] text-white', live && 'ring-2 ring-primary ring-offset-1')}
              style={{ left: `${left}%`, width: `${width}%`, top: 4 + lane * 26, backgroundColor: c?.primaryColor ?? '#6B7280' }}
            >
              {formatVN(m.startAt, 'HH:mm')} {c?.shortName}
            </Link>
          );
        })}
        {nowIn && (
          <div className="absolute inset-y-0 z-[1] w-0.5 bg-primary" style={{ left: `${pct(now)}%` }}>
            <span className="absolute -top-1 -translate-x-1/2 rounded bg-primary px-1 text-[9px] font-semibold text-white">{formatVN(now, 'HH:mm')}</span>
          </div>
        )}
      </div>
      <div className="relative mt-1 h-4 text-[10px] text-fg-muted">
        {(hours > 24 ? [0, 6, 12, 18, 24, 30] : [0, 6, 12, 18, 24]).map((h) => (
          <span key={h} className="absolute -translate-x-1/2" style={{ left: `${(h / hours) * 100}%` }}>
            {String(h === 24 && hours === 24 ? 24 : h % 24).padStart(2, '0')}:00
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------- Workload bars ----------
export function WorkloadBars({ rows, highlightId }: { rows: StaffStat[]; highlightId?: ID }) {
  if (!rows.length) return <EmptyState title="Chưa có thành viên" />;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const pct = r.maxPerWeek ? (r.matches / r.maxPerWeek) * 100 : 0;
        const tone = pct > 100 ? 'bg-danger' : pct >= 80 ? 'bg-warning' : 'bg-success';
        return (
          <li key={r.staffId} className={cn('rounded-md', highlightId === r.staffId && 'bg-primary-soft/40 p-1.5')}>
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <StaffAvatar staffId={r.staffId} size="xs" showName />
              <span className="shrink-0 tabular-nums text-fg-muted">
                <b className={cn('text-fg', pct > 100 && 'text-danger')}>{r.matches}</b>/{r.maxPerWeek} trận{r.newsletterShifts > 0 && ` · ${r.newsletterShifts} bản tin`} · {r.totalHours} giờ
                {r.nightMatches > 0 && ` · ${r.nightMatches} đêm`}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-bg-muted">
              <div className={cn('h-full rounded-full transition-all', tone)} style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Activity feed ----------
export function ActivityFeed({ logs, staff }: { logs: ActivityLog[]; staff: Map<ID, Staff> }) {
  if (!logs.length) return <EmptyState title="Chưa có hoạt động" />;
  return (
    <ul className="space-y-2.5">
      {logs.map((l) => {
        const actor = l.actorId ? staff.get(l.actorId) : undefined;
        const subject = logSubject(l);
        return (
          <li key={l.id} className="flex items-start gap-2 text-xs">
            <StaffAvatar staff={actor} size="xs" />
            <div className="min-w-0 flex-1">
              <div className="leading-snug">
                <b>{actor?.displayName ?? 'Hệ thống'}</b> {actionLabel(l.action)} {entityLabel(l.entity)}
                {subject && <span className="font-medium"> “{subject}”</span>}
              </div>
              {l.note && <div className="truncate text-fg-muted">{l.note}</div>}
              <div className="text-[11px] text-fg-muted">{formatVN(l.createdAt, 'HH:mm dd/MM')}</div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
