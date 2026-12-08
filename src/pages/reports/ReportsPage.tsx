import { useMemo, useState } from 'react';
import { TASKS_ENABLED } from '@/lib/features';
import { AlertTriangle, CalendarSearch, Moon, Repeat, ShieldAlert } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, Input, PageHeader, StatCard, Tabs } from '@/components/ui';
import { DateRangeNav } from '@/components/shared';
import { useCollection, useSettings } from '@/data';
import { addDaysStr, dayRange, formatVN, localDateStr, weekRange, weekStart } from '@/lib/time';
import type { Row } from '@/lib/csv';
import {
  balance,
  eventCounts,
  matchesByChannel,
  matchesByCompetition,
  matchesBySport,
  matchesInRange,
  nearestMatchWeek,
  nightShifts,
  publishingByPlatform,
  round1,
  staffNames,
  staffStats,
  taskStats,
  teamTotals,
  taskTypeNames,
  type CountRow,
  type Range,
  type TaskStatRow,
} from './aggregations';
import { adNames, exclusiveLabel } from './adColumns';
import { ReportSection, type Column } from './ReportSection';

type Mode = 'week' | 'month' | 'custom';

const PALETTE = ['#E30613', '#2563EB', '#16A34A', '#F59E0B', '#9333EA', '#0891B2', '#DB2777', '#65A30D', '#EA580C', '#4B5563'];
const C_PRIMARY = '#E30613';
const C_INFO = '#2563EB';
const C_OK = '#16A34A';
const C_WARN = '#F59E0B';
const C_MUTED = '#9CA3AF';

function monthRange(ym: string): Range {
  const [y, m] = ym.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { start: dayRange(`${ym}-01`).start, end: dayRange(next).start };
}

const axisProps = { tick: { fontSize: 11, fill: '#6B7280' }, stroke: '#D1D5DB' };
const tooltipStyle = { contentStyle: { fontSize: 12, borderRadius: 8 } };

const countCols = (first: string): Column[] => [
  { key: 'name', label: first },
  { key: 'count', label: 'Số trận', align: 'right' },
  { key: 'hours', label: 'Số giờ', align: 'right' },
];
const countRows = (list: CountRow[]): Row[] => list.map((r) => ({ name: r.name, count: r.count, hours: r.hours }));

const taskCols = (first: string): Column[] => [
  { key: 'name', label: first },
  { key: 'total', label: 'Tổng', align: 'right' },
  { key: 'done', label: 'Hoàn thành', align: 'right' },
  { key: 'open', label: 'Tồn', align: 'right' },
  { key: 'overdue', label: 'Quá hạn', align: 'right' },
  { key: 'skipped', label: 'Bỏ qua', align: 'right' },
  { key: 'onTime', label: 'Đúng hạn', align: 'right' },
  { key: 'late', label: 'Trễ hạn', align: 'right' },
  { key: 'rate', label: 'Tỷ lệ đúng hạn', align: 'right' },
];
const taskRows = (list: TaskStatRow[]): Row[] =>
  list.map((r) => ({
    name: r.name,
    total: r.total,
    done: r.done,
    open: r.open,
    overdue: r.overdue,
    skipped: r.skipped,
    onTime: r.onTime,
    late: r.late,
    rate: r.onTimeRate === null ? '—' : `${r.onTimeRate}%`,
  }));

export default function ReportsPage() {
  const matches = useCollection('matches');
  const adBrands = useCollection('adBrands');
  const matchAds = useCollection('matchAdBrands');
  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);
  const assignments = useCollection('assignments');
  const staff = useCollection('staff');
  const competitions = useCollection('competitions');
  const sports = useCollection('sports');
  const channels = useCollection('broadcastChannels');
  const platforms = useCollection('socialPlatforms');
  const tasks = useCollection('tasks');
  const taskTypes = useCollection('taskTypes');
  const publishing = useCollection('publishingRecords');
  const swaps = useCollection('shiftSwapRequests');
  const newsletters = useCollection('newsletters');
  const newsletterTasks = useCollection('newsletterTasks');
  const shiftMinutes = useSettings().newsletter?.shiftMinutes;

  const [mode, setMode] = useState<Mode>('week');
  const [week, setWeek] = useState(() => weekStart(new Date()));
  const [month, setMonth] = useState(() => localDateStr(new Date()).slice(0, 7));
  const [from, setFrom] = useState(() => addDaysStr(localDateStr(new Date()), -29));
  const [to, setTo] = useState(() => localDateStr(new Date()));

  const range: Range = useMemo(() => {
    if (mode === 'week') return weekRange(week);
    if (mode === 'month') return monthRange(month);
    const a = from <= to ? from : to;
    const b = from <= to ? to : from;
    return { start: dayRange(a).start, end: dayRange(b).end };
  }, [mode, week, month, from, to]);

  const lastInstant = new Date(range.end.getTime() - 1);
  const rangeLabel = `${formatVN(range.start, 'dd/MM/yyyy')} – ${formatVN(lastInstant, 'dd/MM/yyyy')}`;
  const fileTag = `${localDateStr(range.start)}_${localDateStr(lastInstant)}`;

  const jumpNearest = () => {
    const ws = nearestMatchWeek(matches, new Date(), weekStart);
    if (!ws) return;
    if (mode === 'month') {
      // month containing the Thursday of that week (ISO-like)
      setMonth(addDaysStr(ws, 3).slice(0, 7));
    } else if (mode === 'custom') {
      setFrom(ws);
      setTo(addDaysStr(ws, 6));
    } else setWeek(ws);
  };

  // ---------- aggregations ----------
  const now = useMemo(() => new Date(), []);
  const inRangeMatches = useMemo(() => matchesInRange(matches, range), [matches, range]);
  const perStaff = useMemo(() => staffStats(staff, matches, assignments, range, { newsletters, newsletterTasks, shiftMinutes }),
    [staff, matches, assignments, range, newsletters, newsletterTasks, shiftMinutes],
  );
  /** staff shown in workload: active members, or anyone who had shifts in the range */
  const workRows = useMemo(
    () => perStaff.filter((r) => r.totalShifts > 0 || staff.find((s) => s.id === r.staffId)?.status === 'active'),
    [perStaff, staff],
  );
  const bal = useMemo(() => balance(workRows.map((r) => r.totalShifts)), [workRows]);
  const balHours = useMemo(() => balance(workRows.map((r) => r.totalHours)), [workRows]);
  const team = useMemo(() => teamTotals(workRows), [workRows]);
  const byComp = useMemo(() => matchesByCompetition(matches, competitions, range), [matches, competitions, range]);
  const bySport = useMemo(() => matchesBySport(matches, competitions, sports, range), [matches, competitions, sports, range]);
  const byChannel = useMemo(() => matchesByChannel(matches, channels, range), [matches, channels, range]);
  const tStaff = useMemo(() => taskStats(tasks, range, now, 'assignee', staffNames(staff)), [tasks, range, now, staff]);
  const tType = useMemo(() => taskStats(tasks, range, now, 'type', taskTypeNames(taskTypes)), [tasks, range, now, taskTypes]);
  const pub = useMemo(() => publishingByPlatform(publishing, platforms, range), [publishing, platforms, range]);
  const ev = useMemo(() => eventCounts(matches, assignments, swaps, range), [matches, assignments, swaps, range]);
  const night = useMemo(() => nightShifts(staff, matches, assignments, range), [staff, matches, assignments, range]);

  const weeksInRange = Math.max(1, (range.end.getTime() - range.start.getTime()) / (7 * 86_400_000));
  const nightTotal = night.reduce((a, r) => a + r.count, 0);

  // ---------- table rows ----------
  const staffCols: Column[] = [
    { key: 'name', label: 'Thành viên' },
    { key: 'matches', label: 'Ca trận', align: 'right' },
    { key: 'nl', label: 'Ca bản tin', align: 'right' },
    { key: 'total', label: 'Tổng ca', align: 'right' },
    { key: 'hours', label: 'Giờ trận', align: 'right' },
    { key: 'nlHours', label: 'Giờ bản tin', align: 'right' },
    { key: 'totalHours', label: 'Tổng giờ', align: 'right' },
    { key: 'night', label: 'Trận đêm', align: 'right' },
    { key: 'high', label: 'Trận ưu tiên cao', align: 'right' },
    { key: 'limit', label: 'Giới hạn (theo kỳ)', align: 'right' },
    { key: 'pct', label: '% giới hạn', align: 'right' },
  ];
  const staffRows: Row[] = workRows.map((r) => {
    const limit = Math.round(r.maxPerWeek * weeksInRange);
    return {
      name: r.name,
      matches: r.matches,
      nl: r.newsletterShifts,
      total: r.totalShifts,
      hours: r.hours,
      nlHours: r.newsletterHours,
      totalHours: r.totalHours,
      night: r.nightMatches,
      high: r.highPriority,
      limit,
      pct: limit ? `${Math.round((r.matches / limit) * 100)}%` : '—',
    };
  });
  const staffFooter: Row = {
    name: 'Tổng',
    matches: team.matches,
    nl: team.newsletterShifts,
    total: team.totalShifts,
    hours: round1(workRows.reduce((a, r) => a + r.hours, 0)),
    nlHours: round1(workRows.reduce((a, r) => a + r.newsletterHours, 0)),
    totalHours: team.totalHours,
    night: workRows.reduce((a, r) => a + r.nightMatches, 0),
    high: workRows.reduce((a, r) => a + r.highPriority, 0),
  };

  const pubCols: Column[] = [
    { key: 'name', label: 'Nền tảng' },
    { key: 'published', label: 'Đã đăng', align: 'right' },
    { key: 'scheduled', label: 'Đã lên lịch', align: 'right' },
    { key: 'error', label: 'Lỗi', align: 'right' },
  ];
  const pubRows: Row[] = pub.map((r) => ({ name: r.name, published: r.published, scheduled: r.scheduled, error: r.error }));

  const evCols: Column[] = [
    { key: 'name', label: 'Chỉ số' },
    { key: 'value', label: 'Số lượng', align: 'right' },
  ];
  const evRows: Row[] = [
    { name: 'Phân công có xung đột', value: ev.conflicts },
    { name: 'Lần ghi đè', value: ev.overrides },
    { name: 'Yêu cầu đổi ca', value: ev.swapsTotal },
    { name: 'Đổi ca đã duyệt', value: ev.swapsApproved },
    { name: 'Đổi ca bị từ chối / hủy', value: ev.swapsRejected },
    { name: 'Đổi ca đang chờ', value: ev.swapsPending },
  ];

  const nightCols: Column[] = [
    { key: 'name', label: 'Thành viên' },
    { key: 'date', label: 'Ngày' },
    { key: 'time', label: 'Giờ bắt đầu' },
    { key: 'title', label: 'Trận' },
    { key: 'exclusive', label: 'Độc quyền' },
    { key: 'ads', label: 'Quảng cáo' },
    { key: 'hours', label: 'Số giờ', align: 'right' },
  ];
  const nightRows: Row[] = night.flatMap((r) =>
    r.shifts.map((s) => ({ name: r.name, date: formatVN(s.startAt, 'EEEEEE dd/MM/yyyy'), time: formatVN(s.startAt, 'HH:mm'), title: s.title, exclusive: exclusiveLabel(matchById.get(s.matchId)?.isExclusive), ads: adNames('match', s.matchId, matchAds, adBrands), hours: s.hours })),
  );
  const nightSumCols: Column[] = [
    { key: 'name', label: 'Thành viên' },
    { key: 'count', label: 'Số ca đêm', align: 'right' },
    { key: 'hours', label: 'Tổng giờ', align: 'right' },
  ];
  const nightSumRows: Row[] = night.map((r) => ({ name: r.name, count: r.count, hours: r.hours }));

  return (
    <div className="space-y-4">
      <PageHeader title="Báo cáo" description={`Khối lượng công việc & sản xuất nội dung · ${rangeLabel} · ${inRangeMatches.length} trận`}>
        <div className="flex flex-wrap items-end gap-3">
          <Tabs<Mode>
            variant="pills"
            value={mode}
            onChange={setMode}
            items={[
              { value: 'week', label: 'Tuần' },
              { value: 'month', label: 'Tháng' },
              { value: 'custom', label: 'Khoảng ngày' },
            ]}
          />
          {mode === 'week' && <DateRangeNav value={week} onChange={setWeek} />}
          {mode === 'month' && (
            <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" aria-label="Chọn tháng" />
          )}
          {mode === 'custom' && (
            <div className="flex items-end gap-2">
              <Input type="date" label="Từ ngày" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
              <Input type="date" label="Đến ngày" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
            </div>
          )}
          <Button variant="outline" size="sm" icon={<CalendarSearch size={14} />} onClick={jumpNearest} disabled={!matches.length}>
            Đến kỳ có lịch gần nhất
          </Button>
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Phân công có xung đột" value={ev.conflicts} icon={<AlertTriangle size={18} />} tone={ev.conflicts ? 'danger' : 'default'} />
        <StatCard label="Lần ghi đè" value={ev.overrides} icon={<ShieldAlert size={18} />} tone={ev.overrides ? 'warning' : 'default'} />
        <StatCard
          label="Yêu cầu đổi ca"
          value={ev.swapsTotal}
          hint={`${ev.swapsApproved} duyệt · ${ev.swapsRejected} từ chối · ${ev.swapsPending} chờ`}
          icon={<Repeat size={18} />}
        />
        <StatCard label="Ca trực đêm" value={nightTotal} hint="Trận bắt đầu 00:00–05:59" icon={<Moon size={18} />} tone="primary" />
      </div>

      <ReportSection
        title="Khối lượng ca trận & bản tin theo thành viên"
        description="Chỉ tính phân công đang hiệu lực trên trận chưa hủy/hoãn. Gồm cả ca bản tin. Số giờ trận đã gồm thời gian đệm."
        fileName={`bao-cao-workload_${fileTag}`}
        columns={staffCols}
        rows={staffRows}
        footer={staffFooter}
        extra={
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <Metric label="Trung bình ca / người" value={team.avgShifts} hint={`${team.avgHours} giờ / người`} />
            <Metric label="Độ lệch chuẩn (ca)" value={bal.std} hint={`Hệ số biến thiên ${bal.cv}%`} warn={bal.cv > 50} />
            <Metric label="Nhiều nhất – ít nhất (ca)" value={`${bal.max} – ${bal.min}`} hint={`Chênh lệch ${bal.spread}`} warn={bal.spread > 3} />
            <Metric label="Độ lệch chuẩn (giờ)" value={balHours.std} hint={`Trung bình ${balHours.mean} giờ`} />
          </div>
        }
        chart={
          <ResponsiveContainer>
            <BarChart data={workRows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
              <XAxis dataKey="name" {...axisProps} />
              <YAxis yAxisId="l" allowDecimals={false} {...axisProps} />
              <YAxis yAxisId="r" orientation="right" {...axisProps} />
              <Tooltip {...tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar yAxisId="l" dataKey="matches" name="Ca trận" stackId="s" fill={C_PRIMARY} />
              <Bar yAxisId="l" dataKey="newsletterShifts" name="Ca bản tin" stackId="s" fill={C_WARN} radius={[4, 4, 0, 0]} />
              <Bar yAxisId="r" dataKey="totalHours" name="Tổng giờ" fill={C_INFO} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        }
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <ReportSection
          title="Số trận theo giải"
          fileName={`bao-cao-theo-giai_${fileTag}`}
          columns={countCols('Giải đấu')}
          rows={countRows(byComp)}
          chart={<CountBar data={byComp} />}
        />
        <ReportSection
          title="Số trận theo môn"
          fileName={`bao-cao-theo-mon_${fileTag}`}
          columns={countCols('Môn')}
          rows={countRows(bySport)}
          chart={<CountPie data={bySport} />}
        />
        <ReportSection
          title="Số trận theo kênh phát sóng"
          description="Trận phát trên nhiều kênh được tính cho từng kênh."
          fileName={`bao-cao-theo-kenh_${fileTag}`}
          columns={countCols('Kênh')}
          rows={countRows(byChannel)}
          chart={<CountPie data={byChannel} />}
        />
      </div>

      {TASKS_ENABLED && (
      <div className="grid gap-4 xl:grid-cols-2">
        <ReportSection
          title="Đầu việc theo thành viên"
          description="Theo hạn chót trong kỳ. Đúng hạn = hoàn thành trước hạn (theo thời điểm cập nhật cuối)."
          fileName={`bao-cao-dau-viec-thanh-vien_${fileTag}`}
          columns={taskCols('Thành viên')}
          rows={taskRows(tStaff)}
          chart={<TaskBar data={tStaff} />}
        />
        <ReportSection
          title="Đầu việc theo loại"
          fileName={`bao-cao-dau-viec-loai_${fileTag}`}
          columns={taskCols('Loại đầu việc')}
          rows={taskRows(tType)}
          chart={<TaskBar data={tType} />}
        />
      </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <ReportSection
          title="Nội dung theo nền tảng"
          fileName={`bao-cao-xuat-ban_${fileTag}`}
          columns={pubCols}
          rows={pubRows}
          chart={
            <ResponsiveContainer>
              <BarChart data={pub} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                <XAxis dataKey="name" {...axisProps} />
                <YAxis allowDecimals={false} {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="published" name="Đã đăng" stackId="a" fill={C_OK} />
                <Bar dataKey="scheduled" name="Đã lên lịch" stackId="a" fill={C_INFO} />
                <Bar dataKey="error" name="Lỗi" stackId="a" fill={C_PRIMARY} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          }
        />
        <ReportSection
          title="Xung đột, ghi đè & đổi ca"
          description="Xung đột/ghi đè: phân công trên trận trong kỳ. Đổi ca: yêu cầu tạo trong kỳ."
          fileName={`bao-cao-xung-dot_${fileTag}`}
          columns={evCols}
          rows={evRows}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <ReportSection
          title="Chấm công trực đêm — tổng hợp"
          description="Trận bắt đầu 00:00–05:59 (giờ VN), phục vụ tính phụ cấp."
          fileName={`cham-cong-truc-dem-tong_${fileTag}`}
          columns={nightSumCols}
          rows={nightSumRows}
          footer={nightSumRows.length ? { name: 'Tổng', count: nightTotal, hours: round1(night.reduce((a, r) => a + r.hours, 0)) } : undefined}
        />
        <ReportSection
          className="xl:col-span-2"
          title="Chấm công trực đêm — chi tiết"
          fileName={`cham-cong-truc-dem-chi-tiet_${fileTag}`}
          columns={nightCols}
          rows={nightRows}
        />
      </div>
    </div>
  );
}

function Metric({ label, value, hint, warn }: { label: string; value: string | number; hint?: string; warn?: boolean }) {
  return (
    <div className="rounded-md border border-border bg-bg-muted/50 px-3 py-2">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className={warn ? 'text-lg font-semibold text-warning' : 'text-lg font-semibold'}>{value}</div>
      {hint && <div className="text-xs text-fg-muted">{hint}</div>}
    </div>
  );
}

function CountBar({ data }: { data: CountRow[] }) {
  return (
    <ResponsiveContainer>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E5E7EB" />
        <XAxis type="number" allowDecimals={false} {...axisProps} />
        <YAxis type="category" dataKey="name" width={90} {...axisProps} />
        <Tooltip {...tooltipStyle} />
        <Bar dataKey="count" name="Số trận" radius={[0, 4, 4, 0]}>
          {data.map((d, i) => (
            <Cell key={d.id} fill={d.color || PALETTE[i % PALETTE.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function CountPie({ data }: { data: CountRow[] }) {
  return (
    <ResponsiveContainer>
      <PieChart>
        <Pie data={data} dataKey="count" nameKey="name" innerRadius="45%" outerRadius="75%" paddingAngle={2} label={{ fontSize: 11 }}>
          {data.map((d, i) => (
            <Cell key={d.id} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip {...tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

function TaskBar({ data }: { data: TaskStatRow[] }) {
  const rows = data.map((d) => ({ name: d.name, done: d.done, openOk: d.open - d.overdue, overdue: d.overdue, skipped: d.skipped }));
  return (
    <ResponsiveContainer>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
        <XAxis dataKey="name" {...axisProps} />
        <YAxis allowDecimals={false} {...axisProps} />
        <Tooltip {...tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="done" name="Hoàn thành" stackId="a" fill={C_OK} />
        <Bar dataKey="openOk" name="Tồn (chưa quá hạn)" stackId="a" fill={C_WARN} />
        <Bar dataKey="overdue" name="Quá hạn" stackId="a" fill={C_PRIMARY} />
        <Bar dataKey="skipped" name="Bỏ qua" stackId="a" fill={C_MUTED} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
