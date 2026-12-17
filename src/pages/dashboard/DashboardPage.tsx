import { newsletterShifts } from '@/lib/shifts';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarDays,
  CalendarOff,
  CalendarSearch,
  Clock,
  FileUp,
  Flame,
  LayoutGrid,
  Plus,
  ShieldAlert,
  UserX,
  Users,
} from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, PageHeader, StatCard, Tabs } from '@/components/ui';
import { DateRangeNav, StaffAvatar } from '@/components/shared';
import { useAuth } from '@/auth';
import { useCollection, useSettings } from '@/data';
import { cn } from '@/lib/cn';
import { addWeeksStr, dayRange, formatVN, localDateStr, matchWeekDay, matchWeekRange, matchWeekStart, weekDays, weekLabel, weekRange, weekStart, weekdayVN } from '@/lib/time';
import type { Match } from '@/types';
import {
  coverageStats,
  matchesInRange,
  nearestMatchWeek,
  staffByMatch,
  staffStats,
  teamTotals,
} from '@/pages/reports/aggregations';
import { dutyStaff, unconfirmedStaff } from './helpers';
import { ActivityFeed, DayTimeline, HotMatchList, MatchRow, WorkloadBars } from './widgets';
import { buildHotItems } from './lib/hotMatches';

type View = 'team' | 'mine';

/** Re-render every minute so "live" and "next 48h" stay fresh. */
function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export default function DashboardPage() {
  const { currentStaff, isManager, role, can } = useAuth();
  const navigate = useNavigate();
  const now = useNow();

  const matches = useCollection('matches');
  const assignments = useCollection('assignments');
  const newsletters = useCollection('newsletters');
  const newsletterTasks = useCollection('newsletterTasks');
  const shiftMinutes = useSettings().newsletter?.shiftMinutes;
  const staff = useCollection('staff');
  const confirmations = useCollection('availabilityConfirmations');
  const logs = useCollection('activityLogs');
  const competitions = useCollection('competitions');

  const isProducer = role === 'producer';
  const [view, setView] = useState<View>(isProducer ? 'mine' : 'team');
  const mine = view === 'mine' && !!currentStaff;
  const meId = currentStaff?.id;

  const thisWeek = weekStart(now);
  const today = localDateStr(now);
  const [week, setWeek] = useState(thisWeek);
  const nextWeek = addWeeksStr(week, 1);

  const byMatch = useMemo(() => staffByMatch(assignments), [assignments]);
  const myMatchIds = useMemo(
    () => new Set(meId ? [...byMatch.entries()].filter(([, ids]) => ids.includes(meId)).map(([mid]) => mid) : []),
    [byMatch, meId],
  );
  const scope = (list: Match[]) => (mine ? list.filter((m) => myMatchIds.has(m.id)) : list);

  const weekMatches = useMemo(() => scope(matchesInRange(matches, matchWeekRange(week))), [matches, week, mine, myMatchIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const todayMatches = useMemo(() => scope(matchesInRange(matches, dayRange(today))), [matches, today, mine, myMatchIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const next48 = useMemo(
    () => scope(matchesInRange(matches, { start: now, end: new Date(now.getTime() + 48 * 3_600_000) })),
    [matches, now, mine, myMatchIds], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const assignmentRoles = useCollection('assignmentRoles');
  const contentLinks = useCollection('contentLinks');
  const hotItems = useMemo(
    () => buildHotItems(scope(matches), assignments, assignmentRoles, contentLinks, now),
    [matches, assignments, assignmentRoles, contentLinks, now, mine, myMatchIds], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hotMissing = hotItems.filter((i) => i.missing.length > 0).length;
  const cov = useMemo(() => coverageStats(weekMatches, assignments), [weekMatches, assignments]);

  // day picked for the timeline: today if inside the shown week, else first day with matches
  const days = weekDays(week);
  const defaultDay = useMemo(() => {
    if (days.includes(today)) return today;
    return days.find((d) => weekMatches.some((m) => matchWeekDay(m.startAt) === d)) ?? days[0];
  }, [week, today, weekMatches]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  useEffect(() => setPickedDay(null), [week]);
  const day = pickedDay && days.includes(pickedDay) ? pickedDay : defaultDay;
  const dayMatches = useMemo(() => weekMatches.filter((m) => matchWeekDay(m.startAt) === day), [weekMatches, day]);

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const compMap = useMemo(() => new Map(competitions.map((c) => [c.id, c])), [competitions]);
  const workload = useMemo(
    () =>
      staffStats(dutyStaff(staff), matches, assignments, matchWeekRange(week), { newsletters, newsletterTasks, shiftMinutes }).sort(
        (a, b) => b.totalShifts - a.totalShifts || a.name.localeCompare(b.name),
      ),
    [staff, matches, assignments, week, newsletters, newsletterTasks, shiftMinutes],
  );
  const team = useMemo(() => teamTotals(workload), [workload]);

  const unconfirmed = useMemo(() => unconfirmedStaff(staff, confirmations, nextWeek), [staff, confirmations, nextWeek]);
  const meUnconfirmed = !!meId && unconfirmed.some((s) => s.id === meId);
  const recentLogs = useMemo(
    () => [...logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter((l) => !mine || l.actorId === meId).slice(0, 12),
    [logs, mine, meId],
  );

  const nearest = useMemo(() => nearestMatchWeek(mine ? matches.filter((m) => myMatchIds.has(m.id)) : matches, now, matchWeekStart), [matches, now, mine, myMatchIds]);
  const go = (path: string) => navigate(path);
  const mq = (filter: string) => go(`/matches?week=${week}&filter=${filter}`);
  const myWork = workload.find((w) => w.staffId === meId);
  const myNlShifts = useMemo(
    () => (meId ? newsletterShifts(newsletters, newsletterTasks, { shiftMinutes }).filter((s) => s.staffId === meId) : []),
    [newsletters, newsletterTasks, shiftMinutes, meId],
  );
  const nlToday = myNlShifts.filter((s) => localDateStr(new Date(s.end)) === today).length;
  const { start: wkStart, end: wkEnd } = weekRange(week);
  const nlWeek = myNlShifts.filter((s) => s.end >= wkStart.getTime() && s.end < wkEnd.getTime()).length;
  const splitHint = (matchesN: number, nlN: number) => `${matchesN} trận · ${nlN} bản tin`;

  return (
    <div className="space-y-4">
      <PageHeader
        title={mine ? 'Tổng quan của tôi' : 'Tổng quan'}
        description={`Xin chào ${currentStaff?.displayName ?? ''} · ${weekdayVN(now)} ${formatVN(now, 'dd/MM/yyyy HH:mm')}`}
        actions={
          currentStaff && role !== 'viewer' ? (
            <Tabs<View>
              variant="pills"
              value={view}
              onChange={setView}
              items={[
                { value: 'team', label: 'Toàn đội', icon: <Users size={14} /> },
                { value: 'mine', label: 'Của tôi', icon: <CalendarCheck size={14} /> },
              ]}
            />
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <DateRangeNav value={week} onChange={setWeek} />
          {nearest && nearest !== week && (
            <Button variant="outline" size="sm" icon={<CalendarSearch size={14} />} onClick={() => setWeek(nearest)}>
              Đến tuần có lịch gần nhất
            </Button>
          )}
        </div>
      </PageHeader>

      {/* ---------- KPI ---------- */}
      {mine ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <StatCard label="Ca trực hôm nay" value={todayMatches.length + nlToday} hint={splitHint(todayMatches.length, nlToday)} icon={<Clock size={18} />} tone="primary" onClick={() => go('/my')} />
          <StatCard
            label="Ca trực trong tuần"
            value={weekMatches.length + nlWeek}
            hint={myWork ? `${myWork.matches} trận · ${myWork.newsletterShifts} bản tin · ${myWork.totalHours} giờ · giới hạn ${myWork.maxPerWeek} trận` : undefined}
            icon={<CalendarDays size={18} />}
            onClick={() => go('/my')}
          />
          <StatCard
            label="Lịch bận tuần sau"
            value={meUnconfirmed ? 'Chưa xác nhận' : 'Đã xác nhận'}
            hint={weekLabel(nextWeek)}
            icon={<CalendarOff size={18} />}
            tone={meUnconfirmed ? 'warning' : 'success'}
            onClick={() => go('/busy')}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <StatCard
            label="Trận hôm nay"
            value={todayMatches.length}
            hint={`Tuần đang xem: ${weekMatches.length} trận`}
            icon={<CalendarDays size={18} />}
            tone="primary"
            onClick={() => go(`/matches?week=${thisWeek}`)}
          />
          <StatCard label="Chưa phân công" value={cov.unassigned} icon={<UserX size={18} />} tone={cov.unassigned ? 'danger' : 'success'} onClick={() => mq('unassigned')} />
          <StatCard label="Thiếu người" value={cov.understaffed} icon={<Users size={18} />} tone={cov.understaffed ? 'warning' : 'success'} onClick={() => mq('understaffed')} />
          <StatCard label="Có xung đột" value={cov.conflict} icon={<AlertTriangle size={18} />} tone={cov.conflict ? 'danger' : 'success'} onClick={() => mq('conflict')} />
          <StatCard label="Đã ghi đè" value={cov.overridden} icon={<ShieldAlert size={18} />} tone={cov.overridden ? 'warning' : 'default'} onClick={() => mq('overridden')} />
          <StatCard
            label="Trận HOT thiếu người"
            value={hotMissing}
            hint={`${hotItems.length} trận HOT sắp tới`}
            icon={<Flame size={18} />}
            tone={hotMissing ? 'danger' : 'success'}
            onClick={() => go('/matches')}
          />
          <StatCard
            label="Trận trong tuần"
            value={weekMatches.length}
            hint={weekLabel(week)}
            icon={<CalendarCheck size={18} />}
            onClick={() => go(`/matches?week=${week}`)}
          />
          <StatCard
            label="Chưa xác nhận lịch bận tuần sau"
            value={unconfirmed.length}
            hint={`${weekLabel(nextWeek)} · ${dutyStaff(staff).length - unconfirmed.length}/${dutyStaff(staff).length} đã xác nhận`}
            icon={<CalendarOff size={18} />}
            tone={unconfirmed.length ? 'warning' : 'success'}
            onClick={() => go('/busy?tab=manager')}
            className="col-span-2 md:col-span-1 xl:col-span-2"
          />
        </div>
      )}

      {/* ---------- Quick actions ---------- */}
      {role !== 'viewer' && (
        <div className="flex flex-wrap gap-2">
          {can('editMatch') && (
            <Button size="sm" icon={<Plus size={14} />} onClick={() => go('/matches?new=1')}>
              Thêm trận
            </Button>
          )}
          {can('import') && (
            <Button size="sm" variant="outline" icon={<FileUp size={14} />} onClick={() => go('/matches/import')}>
              Import lịch
            </Button>
          )}
          {can('editOwnBusy') && (
            <Button size="sm" variant="outline" icon={<CalendarOff size={14} />} onClick={() => go('/busy')}>
              Đăng ký bận
            </Button>
          )}
          {isManager ? (
            <Button size="sm" variant="outline" icon={<LayoutGrid size={14} />} onClick={() => go('/board')}>
              Mở bảng phân công
            </Button>
          ) : (
            <Button size="sm" variant="outline" icon={<CalendarCheck size={14} />} onClick={() => go('/my')}>
              Lịch của tôi
            </Button>
          )}
        </div>
      )}

      {/* ---------- Timeline + next 48h ---------- */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title={mine ? 'Ca trực của tôi theo ngày' : 'Ca trực theo dòng thời gian'}
            description={`${weekdayVN(dayRange(day).start)} ${formatVN(dayRange(day).start, 'dd/MM/yyyy')} · ${dayMatches.length} trận`}
          />
          <CardBody className="space-y-3">
            <div className="flex flex-wrap gap-1">
              {days.map((d) => {
                const n = weekMatches.filter((m) => matchWeekDay(m.startAt) === d).length;
                const start = dayRange(d).start;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setPickedDay(d)}
                    className={cn(
                      'flex min-w-[56px] flex-col items-center rounded-md border px-2 py-1 text-xs transition-colors',
                      d === day ? 'border-primary bg-primary-soft text-primary' : 'border-border hover:bg-bg-muted',
                      d === today && d !== day && 'border-primary/40',
                    )}
                  >
                    <span className="font-semibold">{d === today ? 'Hôm nay' : weekdayVN(start)}</span>
                    <span className="text-[11px] text-fg-muted">{formatVN(start, 'dd/MM')}</span>
                    <span className={cn('mt-0.5 text-[11px] font-semibold', n ? 'text-fg' : 'text-fg-muted')}>{n} trận</span>
                  </button>
                );
              })}
            </div>
            <DayTimeline day={day} matches={dayMatches} now={now} competitions={compMap} />
            {dayMatches.length ? (
              <div className="space-y-1.5">
                {dayMatches.map((m) => (
                  <MatchRow key={m.id} match={m} staffIds={byMatch.get(m.id) ?? []} now={now} highlightStaffId={meId} />
                ))}
              </div>
            ) : (
              <EmptyState icon={<CalendarDays size={28} strokeWidth={1.5} />} title="Không có trận trong ngày này" />
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="48 giờ tới" description={`${formatVN(now, 'HH:mm dd/MM')} → ${formatVN(new Date(now.getTime() + 48 * 3_600_000), 'HH:mm dd/MM')}`} />
          <CardBody className="space-y-1.5">
            {next48.length ? (
              next48.map((m) => <MatchRow key={m.id} match={m} staffIds={byMatch.get(m.id) ?? []} now={now} showDate highlightStaffId={meId} />)
            ) : (
              <EmptyState
                icon={<Clock size={28} strokeWidth={1.5} />}
                title={mine ? 'Bạn không có ca trực trong 48 giờ tới' : 'Không có trận trong 48 giờ tới'}
                description={nearest && nearest !== week ? `Lịch gần nhất: ${weekLabel(nearest)}` : undefined}
              />
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Trận HOT hôm nay / sắp tới" description="Từ bây giờ đến 3 ngày tới" />
        <CardBody>
          <HotMatchList items={hotItems} competitions={compMap} />
        </CardBody>
      </Card>

      {/* ---------- Workload / tasks / activity ---------- */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Khối lượng thành viên" description={`${weekLabel(week)} · so với giới hạn trận/tuần · TB ${team.avgShifts} ca (${team.avgHours} giờ)/người`} />
          <CardBody>
            <WorkloadBars rows={workload} highlightId={meId} />
          </CardBody>
        </Card>

        {mine ? null : (
          <Card>
            <CardHeader
              title="Chưa xác nhận lịch bận tuần sau"
              description={weekLabel(nextWeek)}
              actions={
                <Link to="/busy?tab=manager" className="text-xs text-primary hover:underline">
                  Quản lý
                </Link>
              }
            />
            <CardBody className="space-y-4">
              {unconfirmed.length ? (
                <div className="flex flex-wrap gap-2">
                  {unconfirmed.map((s) => (
                    <Badge key={s.id} variant="outline" className="py-1">
                      <StaffAvatar staff={s} size="xs" showName />
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-success">Tất cả thành viên đã xác nhận.</p>
              )}
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader
            title={mine ? 'Hoạt động gần đây của tôi' : 'Hoạt động gần đây'}
            actions={
              <Link to="/activity" className="text-xs text-primary hover:underline">
                Xem tất cả
              </Link>
            }
          />
          <CardBody className="max-h-[420px] overflow-y-auto">
            <ActivityFeed logs={recentLogs} staff={staffMap} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

