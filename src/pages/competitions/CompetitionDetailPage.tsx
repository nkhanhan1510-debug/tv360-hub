import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ClipboardList, ExternalLink, Eye, EyeOff, FolderOpen, History, ListChecks, Pencil, Trophy, Users } from 'lucide-react';
import { db, useCollection, useEntity, useLookup } from '@/data';
import { useAuth } from '@/auth';
import { TASKS_ENABLED } from '@/lib/features';
import { StaffAvatar, StatusBadge } from '@/components/shared';
import { Badge, Button, Card, CardHeader, EmptyState, PageSpinner, StatCard, Table, TBody, TD, TH, THead, TR, Tabs, useToast } from '@/components/ui';
import { isActiveAssignment, isActiveMatch } from '@/lib/conflicts';
import { formatVN, matchWeekRange, nowISO, weekStart, weekdayVN } from '@/lib/time';
import { cn } from '@/lib/cn';
import { TASK_STATUS_LABEL, type Match, type TaskStatus } from '@/types';
import { CompetitionLogo, LicenseBadge } from './components/CompetitionLogo';
import { CompetitionEditModal } from './components/CompetitionEditModal';
import { LinksPanel, useLinkActions } from './components/LinksPanel';
import { SeasonsPanel } from './components/SeasonsPanel';
import { TemplatesPanel } from './components/TemplatesPanel';
import { MembersPanel } from './components/MembersPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { contrastText } from './lib/helpers';
import { sheetStageName } from '@/pages/matches/lib/pure';
import { MatchTitle } from '@/features/teamLogos';

type TabKey = 'overview' | 'schedule' | 'assets' | 'seasons' | 'templates' | 'members' | 'history';
const TAB_KEYS: TabKey[] = ['overview', 'schedule', 'assets', 'seasons', ...(TASKS_ENABLED ? (['templates'] as TabKey[]) : []), 'members', 'history'];

export default function CompetitionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const competition = useEntity('competitions', id);
  const competitionsLoaded = useCollection('competitions').length > 0;
  const sport = useEntity('sports', competition?.sportId);
  const seasons = useCollection('seasons');
  const allMatches = useCollection('matches');
  const links = useCollection('competitionLinks');
  const { can } = useAuth();
  const canManage = can('manageCompetition');
  const toast = useToast();
  const linkActions = useLinkActions();
  const [editing, setEditing] = useState(false);

  const t = params.get('tab') as TabKey | null;
  const tab: TabKey = t && TAB_KEYS.includes(t) ? t : 'overview';
  const setTab = (v: TabKey) => {
    const p = new URLSearchParams(params);
    p.set('tab', v);
    setParams(p, { replace: true });
  };

  const matches = useMemo(() => allMatches.filter((m) => m.competitionId === id).sort((a, b) => a.startAt.localeCompare(b.startAt)), [allMatches, id]);
  const currentSeason = seasons.find((s) => s.competitionId === id && s.isCurrent);
  const activeLinks = links.filter((l) => l.competitionId === id && l.isActive);

  if (!competition) {
    if (!competitionsLoaded) return <PageSpinner />;
    return (
      <EmptyState
        icon={<Trophy size={32} strokeWidth={1.5} />}
        title="Không tìm thấy giải đấu"
        description="Giải đấu có thể đã bị xóa."
        action={
          <Button variant="outline" icon={<ArrowLeft size={14} />} onClick={() => navigate('/competitions')}>
            Về danh sách giải
          </Button>
        }
      />
    );
  }

  const fg = contrastText(competition.primaryColor);
  const toggleActive = () => {
    db.update('competitions', competition.id, { isActive: !competition.isActive }, { action: competition.isActive ? 'hide' : 'show' });
    toast.success(competition.isActive ? 'Đã ẩn giải đấu' : 'Đã hiện lại giải đấu');
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link to="/competitions" className="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
          <ArrowLeft size={14} /> Giải đấu
        </Link>
      </div>
      <div
        className="relative overflow-hidden rounded-xl p-5 shadow-sm"
        style={{
          background: competition.secondaryColor
            ? `linear-gradient(120deg, ${competition.primaryColor} 0%, ${competition.primaryColor} 60%, ${competition.secondaryColor} 100%)`
            : competition.primaryColor,
          color: fg,
        }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <CompetitionLogo competition={competition} size="xl" className="ring-2 ring-white/40" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{competition.name}</h1>
              <span className="rounded bg-black/15 px-2 py-0.5 text-sm font-semibold">{competition.shortName}</span>
              {!competition.isActive && <span className="rounded bg-black/25 px-2 py-0.5 text-xs">Đã ẩn</span>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm opacity-90">
              {sport && (
                <span>
                  {sport.icon} {sport.name}
                </span>
              )}
              {competition.groupName && <span>· {competition.groupName}</span>}
              {currentSeason && <span>· Mùa {currentSeason.name}</span>}
            </div>
            {competition.description && <p className="mt-1 max-w-3xl text-sm opacity-90">{competition.description}</p>}
            <div className="mt-2 inline-flex rounded-md bg-white/90 px-1 py-0.5">
              <LicenseBadge status={competition.licenseStatus} />
            </div>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={competition.isActive ? <EyeOff size={14} /> : <Eye size={14} />} onClick={toggleActive}>
                {competition.isActive ? 'Ẩn giải' : 'Hiện giải'}
              </Button>
              <Button variant="secondary" icon={<Pencil size={14} />} onClick={() => setEditing(true)}>
                Sửa giải đấu
              </Button>
            </div>
          )}
        </div>
        {activeLinks.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/20 pt-3">
            <FolderOpen size={15} />
            <span className="text-sm font-medium">Tài nguyên nhanh:</span>
            {activeLinks.slice(0, 5).map((l) => (
              <button
                key={l.id}
                onClick={() => linkActions.open(l)}
                className="inline-flex items-center gap-1 rounded-md bg-white/90 px-2 py-1 text-xs font-medium text-gray-900 hover:bg-white"
              >
                <ExternalLink size={12} /> {l.title}
              </button>
            ))}
            {activeLinks.length > 5 && (
              <button onClick={() => setTab('assets')} className="text-xs underline">
                +{activeLinks.length - 5} link khác
              </button>
            )}
          </div>
        )}
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Tổng quan', icon: <Trophy size={14} /> },
          { value: 'schedule', label: 'Lịch thi đấu', icon: <CalendarDays size={14} />, count: matches.length },
          { value: 'assets', label: 'Bộ nhận diện & Tài nguyên', icon: <FolderOpen size={14} />, count: activeLinks.length },
          { value: 'seasons', label: 'Mùa giải & Bảng đấu', icon: <ClipboardList size={14} /> },
          ...(TASKS_ENABLED ? [{ value: 'templates' as const, label: 'Mẫu đầu việc', icon: <ListChecks size={14} /> }] : []),
          { value: 'members', label: 'Thành viên phụ trách', icon: <Users size={14} /> },
          { value: 'history', label: 'Lịch sử', icon: <History size={14} /> },
        ]}
      />

      {tab === 'overview' && <Overview competitionId={competition.id} matches={matches} onTab={setTab} />}
      {tab === 'schedule' && <Schedule competitionId={competition.id} matches={matches} />}
      {tab === 'assets' && <LinksPanel competition={competition} canEdit={canManage} />}
      {tab === 'seasons' && <SeasonsPanel competition={competition} canEdit={canManage} />}
      {tab === 'templates' && <TemplatesPanel competition={competition} canEdit={canManage} />}
      {tab === 'members' && <MembersPanel competition={competition} canEdit={canManage} />}
      {tab === 'history' && <HistoryPanel competitionId={competition.id} />}

      {editing && (
        <CompetitionEditModal
          competition={competition}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            toast.success('Đã cập nhật giải đấu');
          }}
        />
      )}
    </div>
  );
}

function MatchRow({ m, staffIds }: { m: Match; staffIds: string[] }) {
  const stage = useEntity('stages', m.stageId);
  return (
    <TR>
      <TD className="whitespace-nowrap">
        <div className="font-medium">
          {weekdayVN(m.startAt)} {formatVN(m.startAt, 'dd/MM')}
        </div>
        <div className="text-xs text-fg-muted">{formatVN(m.startAt, 'HH:mm')}</div>
      </TD>
      <TD>
        <Link to={`/matches?id=${m.id}`} className="font-medium hover:text-primary hover:underline">
          <MatchTitle match={m} />
        </Link>
        {m.priority !== 'normal' && (
          <span className="ml-2">
            <StatusBadge kind="priority" status={m.priority} />
          </span>
        )}
      </TD>
      <TD>{stage?.name || sheetStageName(m) || <span className="text-fg-muted">—</span>}</TD>
      <TD>
        <div className="flex -space-x-1">
          {staffIds.length ? staffIds.map((s) => <StaffAvatar key={s} staffId={s} size="xs" />) : <Badge variant="warning">Chưa phân công</Badge>}
        </div>
      </TD>
      <TD>
        <StatusBadge kind="match" status={m.status} />
      </TD>
    </TR>
  );
}

function useStaffByMatch() {
  const assignments = useCollection('assignments');
  return useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of assignments) if (isActiveAssignment(a)) m.set(a.matchId, [...new Set([...(m.get(a.matchId) ?? []), a.staffId])]);
    return m;
  }, [assignments]);
}

function MatchTable({ matches }: { matches: Match[] }) {
  const staffByMatch = useStaffByMatch();
  return (
    <Table>
      <THead>
        <TR>
          <TH>Thời gian</TH>
          <TH>Trận / sự kiện</TH>
          <TH className="whitespace-nowrap">Vòng/Bảng</TH>
          <TH>Phụ trách</TH>
          <TH>Trạng thái</TH>
        </TR>
      </THead>
      <TBody>
        {matches.map((m) => (
          <MatchRow key={m.id} m={m} staffIds={staffByMatch.get(m.id) ?? []} />
        ))}
      </TBody>
    </Table>
  );
}

function Overview({ competitionId, matches, onTab }: { competitionId: string; matches: Match[]; onTab: (t: TabKey) => void }) {
  const tasks = useCollection('tasks');
  const assignments = useCollection('assignments');
  const staffById = useLookup('staff');
  const now = nowISO();
  const { start, end } = matchWeekRange(weekStart(new Date()));
  const weekMatches = matches.filter((m) => isActiveMatch(m) && new Date(m.startAt) >= start && new Date(m.startAt) < end);
  const upcoming = matches.filter((m) => isActiveMatch(m) && m.status !== 'finished' && m.startAt >= now).slice(0, 8);
  const matchIds = new Set(matches.map((m) => m.id));
  const compTasks = tasks.filter((t) => t.competitionId === competitionId || (t.matchId && matchIds.has(t.matchId)));
  const relevantTasks = compTasks.filter((t) => t.status !== 'skipped');
  const done = relevantTasks.filter((t) => t.status === 'done').length;
  const pct = relevantTasks.length ? Math.round((done / relevantTasks.length) * 100) : 0;
  const overdue = relevantTasks.filter((t) => t.status !== 'done' && t.deadlineAt && t.deadlineAt < now).length;
  const unassigned = upcoming.filter((m) => !assignments.some((a) => a.matchId === m.id && isActiveAssignment(a))).length;

  const byStatus = (Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((s) => ({ s, n: compTasks.filter((t) => t.status === s).length })).filter((x) => x.n);

  const staffCount = useMemo(() => {
    const upIds = new Set(matches.filter((m) => m.startAt >= start.toISOString()).map((m) => m.id));
    const c = new Map<string, number>();
    assignments.forEach((a) => isActiveAssignment(a) && upIds.has(a.matchId) && c.set(a.staffId, (c.get(a.staffId) ?? 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [assignments, matches, start]);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Trận tuần này" value={weekMatches.length} icon={<CalendarDays size={18} />} tone="primary" onClick={() => onTab('schedule')} />
        <StatCard label="Trận sắp tới chưa phân công" value={unassigned} hint={`trong ${upcoming.length} trận gần nhất`} icon={<Users size={18} />} tone={unassigned ? 'warning' : 'success'} />
        {TASKS_ENABLED && <StatCard label="Tiến độ đầu việc" value={`${pct}%`} hint={`${done}/${relevantTasks.length} hoàn thành`} icon={<ListChecks size={18} />} tone="success" />}
        {TASKS_ENABLED && <StatCard label="Đầu việc quá hạn" value={overdue} icon={<ClipboardList size={18} />} tone={overdue ? 'danger' : 'default'} />}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Trận sắp tới"
            actions={
              <Button size="xs" variant="ghost" onClick={() => onTab('schedule')}>
                Xem tất cả
              </Button>
            }
          />
          <div className="p-3">{upcoming.length ? <MatchTable matches={upcoming} /> : <EmptyState title="Không có trận sắp tới" />}</div>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Đang phụ trách (từ tuần này)" />
            <div className="flex flex-col gap-2 p-4">
              {staffCount.length ? (
                staffCount.map(([sid, n]) => (
                  <div key={sid} className="flex items-center justify-between">
                    <StaffAvatar staff={staffById.get(sid)} staffId={sid} showName />
                    <span className="text-sm text-fg-muted">{n} trận</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-fg-muted">Chưa có phân công.</p>
              )}
            </div>
          </Card>
          {TASKS_ENABLED && (
          <Card>
            <CardHeader title="Tiến độ đầu việc" />
            <div className="flex flex-col gap-3 p-4">
              <div className="h-2 overflow-hidden rounded-full bg-bg-muted">
                <div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} />
              </div>
              {byStatus.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {byStatus.map(({ s, n }) => (
                    <span key={s} className="inline-flex items-center gap-1">
                      <StatusBadge kind="task" status={s} /> <span className="text-xs font-medium">{n}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-fg-muted">Chưa có đầu việc.</p>
              )}
            </div>
          </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Schedule({ competitionId, matches }: { competitionId: string; matches: Match[] }) {
  const navigate = useNavigate();
  const [scope, setScope] = useState<'upcoming' | 'past' | 'all'>('upcoming');
  const now = nowISO();
  const list = scope === 'all' ? matches : scope === 'upcoming' ? matches.filter((m) => m.startAt >= now || m.status === 'live') : [...matches.filter((m) => m.startAt < now)].reverse();
  return (
    <Card>
      <CardHeader
        title="Lịch thi đấu của giải"
        actions={
          <Button size="sm" variant="outline" icon={<ExternalLink size={14} />} onClick={() => navigate(`/matches?competition=${competitionId}`)}>
            Mở trong Lịch thi đấu
          </Button>
        }
      />
      <div className="flex flex-col gap-3 p-4">
        <Tabs
          variant="pills"
          value={scope}
          onChange={setScope}
          items={[
            { value: 'upcoming', label: 'Sắp tới', count: matches.filter((m) => m.startAt >= now || m.status === 'live').length },
            { value: 'past', label: 'Đã qua', count: matches.filter((m) => m.startAt < now).length },
            { value: 'all', label: 'Tất cả', count: matches.length },
          ]}
        />
        <div className={cn(!list.length && 'hidden')}>
          <MatchTable matches={list} />
        </div>
        {!list.length && <EmptyState icon={<CalendarDays size={28} strokeWidth={1.5} />} title="Không có trận" />}
      </div>
    </Card>
  );
}
