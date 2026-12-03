import { TASKS_ENABLED } from '@/lib/features';
import type {
  AppSettings,
  Assignment,
  AvailabilityConfirmation,
  Competition,
  CompetitionLink,
  ID,
  Match,
  Notification,
  NotificationType,
  Staff,
  Task,
} from '@/types';
import { addWeeksStr, formatVN, fromLocalInput, localDateStr, matchInterval, nightLabel, toZoned, weekLabel, weekStart } from '@/lib/time';

/** Snapshot of the collections the reminder engine needs. */
export interface ReminderData {
  staff: Staff[];
  matches: Match[];
  assignments: Assignment[];
  competitions: Competition[];
  competitionLinks: CompetitionLink[];
  tasks: Task[];
  availabilityConfirmations: AvailabilityConfirmation[];
  notifications: Notification[];
}

export type ReminderSettings = Pick<AppSettings, 'reminderHour' | 'reminderBeforeMin'>;

export interface DueReminder {
  /** deterministic dedupe key */
  key: string;
  recipientId: ID;
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
}

export interface ComputeOptions {
  /** only generate for these staff ids (e.g. current user in Supabase mode). Default: all active staff. */
  recipientIds?: ID[];
  /** per-recipient type preference (in-app). Default: all enabled. */
  isEnabled?: (staffId: ID, type: NotificationType) => boolean;
}

/** Task deadline "sắp đến hạn" window. */
export const TASK_DUE_SOON_MS = 2 * 3_600_000;
/** Overdue tasks older than this are not notified (avoid flooding with stale data). */
export const TASK_OVERDUE_MAX_AGE_MS = 3 * 24 * 3_600_000;
/** Saturday reminder hour (VN local). */
export const BUSY_REMINDER_HOUR = 10;

const DONE_TASK = new Set(['done', 'skipped']);
const VISIBLE_ASSIGNMENT = new Set(['published', 'completed']);
const ACTIVE_MATCH = (m: Match) => m.status !== 'cancelled' && m.status !== 'postponed' && m.status !== 'finished';

/** Signature used to check whether an equivalent notification already exists. */
export const notificationSignature = (n: Pick<Notification, 'recipientId' | 'type' | 'title' | 'link'>) =>
  `${n.recipientId}|${n.type}|${n.link ?? ''}|${n.title}`;

/**
 * Pure: compute reminders that are due at `now` and have not been sent yet.
 * Dedupe: skip when `sentKeys` has the key OR an existing notification has the same recipient+type+link+title.
 */
export function computeDueReminders(
  now: Date,
  data: ReminderData,
  settings: ReminderSettings,
  sentKeys: ReadonlySet<string>,
  opts: ComputeOptions = {},
): DueReminder[] {
  const t = now.getTime();
  const out: DueReminder[] = [];
  const existing = new Set(data.notifications.map(notificationSignature));
  const enabled = opts.isEnabled ?? (() => true);
  const scope = opts.recipientIds ? new Set(opts.recipientIds) : null;
  const staffList = data.staff.filter((s) => s.status === 'active' && (!scope || scope.has(s.id)));
  const matchById = new Map(data.matches.map((m) => [m.id, m]));
  const compById = new Map(data.competitions.map((c) => [c.id, c]));

  const push = (r: DueReminder) => {
    if (sentKeys.has(r.key)) return;
    if (existing.has(notificationSignature(r))) return;
    if (!enabled(r.recipientId, r.type)) return;
    existing.add(notificationSignature(r));
    out.push(r);
  };

  // assignments visible to staff, joined with active matches
  const duties = data.assignments
    .filter((a) => VISIBLE_ASSIGNMENT.has(a.status))
    .map((a) => ({ a, m: matchById.get(a.matchId) }))
    .filter((x): x is { a: Assignment; m: Match } => !!x.m && ACTIVE_MATCH(x.m))
    .map((x) => ({ ...x, iv: matchInterval(x.m) }));

  const today = localDateStr(now);
  const zNow = toZoned(now);

  // (a) daily summary at reminderHour for the next 24h
  const anchor = new Date(fromLocalInput(today, `${String(settings.reminderHour).padStart(2, '0')}:00`));
  if (t >= anchor.getTime()) {
    const windowEnd = anchor.getTime() + 24 * 3_600_000;
    for (const s of staffList) {
      const mine = duties
        .filter((d) => d.a.staffId === s.id && d.iv.end.getTime() > t && new Date(d.m.startAt).getTime() < windowEnd)
        .sort((x, y) => x.m.startAt.localeCompare(y.m.startAt));
      if (!mine.length) continue;
      const lines = mine.map((d) => {
        const comp = compById.get(d.m.competitionId);
        const night = nightLabel(d.m.startAt);
        return `• ${formatVN(d.m.startAt, 'HH:mm dd/MM')}${night ? ` (${night})` : ''} — ${comp ? `[${comp.shortName}] ` : ''}${d.m.title}`;
      });
      const nights = mine.filter((d) => nightLabel(d.m.startAt)).length;
      push({
        key: `daily:${s.id}:${today}`,
        recipientId: s.id,
        type: 'daily_summary',
        title: `Lịch trực 24h tới (${formatVN(now, 'dd/MM')}): ${mine.length} ca${nights ? `, ${nights} trận đêm` : ''}`,
        body: lines.join('\n'),
        link: `/my?date=${today}`,
      });
    }
  }

  // (b) shift starting soon
  const beforeMs = Math.max(0, settings.reminderBeforeMin) * 60_000;
  for (const d of duties) {
    if (scope && !scope.has(d.a.staffId)) continue;
    const s = staffList.find((x) => x.id === d.a.staffId);
    if (!s) continue;
    const start = d.iv.start.getTime();
    if (t < start - beforeMs || t >= start) continue;
    const comp = compById.get(d.m.competitionId);
    const brand =
      data.competitionLinks.find((l) => l.competitionId === d.m.competitionId && l.isActive && l.kind === 'brand_assets') ??
      data.competitionLinks.find((l) => l.competitionId === d.m.competitionId && l.isActive);
    const mins = Math.max(1, Math.round((start - t) / 60_000));
    push({
      key: `shift:${d.a.id}:${d.m.startAt}`,
      recipientId: s.id,
      type: 'shift_reminder',
      title: `Ca sắp bắt đầu (${formatVN(d.iv.start, 'HH:mm dd/MM')}): ${d.m.title}`,
      body: [
        `Còn khoảng ${mins} phút. Trận bắt đầu ${formatVN(d.m.startAt, 'HH:mm dd/MM')}${comp ? ` — ${comp.name}` : ''}.`,
        brand ? `Bộ nhận diện: ${brand.title} — ${brand.url}` : 'Giải chưa có link Bộ nhận diện.',
      ].join('\n'),
      link: `/competitions/${d.m.competitionId}`,
    });
  }

  // (c) Saturday 10:00: staff without confirmation for next week
  if (zNow.getDay() === 6 && zNow.getHours() >= BUSY_REMINDER_HOUR) {
    const next = addWeeksStr(weekStart(now), 1);
    const confirmed = new Set(data.availabilityConfirmations.filter((c) => c.weekStart === next).map((c) => c.staffId));
    for (const s of staffList) {
      if (s.systemRole === 'viewer' || confirmed.has(s.id)) continue;
      push({
        key: `busy:${s.id}:${next}`,
        recipientId: s.id,
        type: 'busy_reminder',
        title: `Nhắc xác nhận lịch bận ${weekLabel(next)}`,
        body: 'Bạn chưa xác nhận lịch bận tuần sau. Hãy đăng ký giờ bận (nếu có) và bấm "Xác nhận" trước hạn chốt.',
        link: `/busy?week=${next}`,
      });
    }
  }

  // (d) tasks due soon / overdue
  for (const task of TASKS_ENABLED ? data.tasks : []) {
    if (!task.assigneeId || !task.deadlineAt || DONE_TASK.has(task.status)) continue;
    if (scope && !scope.has(task.assigneeId)) continue;
    if (!staffList.some((s) => s.id === task.assigneeId)) continue;
    const dl = new Date(task.deadlineAt).getTime();
    if (isNaN(dl)) continue;
    const when = formatVN(task.deadlineAt, 'HH:mm dd/MM');
    if (t < dl && dl - t <= TASK_DUE_SOON_MS) {
      push({
        key: `taskdue:${task.id}:${task.deadlineAt}`,
        recipientId: task.assigneeId,
        type: 'task_due',
        title: `Đầu việc sắp đến hạn (${when}): ${task.title}`,
        body: `Còn khoảng ${Math.max(1, Math.round((dl - t) / 60_000))} phút.`,
      });
    } else if (t >= dl && t - dl <= TASK_OVERDUE_MAX_AGE_MS) {
      push({
        key: `taskover:${task.id}:${task.deadlineAt}`,
        recipientId: task.assigneeId,
        type: 'task_overdue',
        title: `Đầu việc quá hạn (${when}): ${task.title}`,
        body: 'Đầu việc đã quá hạn nhưng chưa hoàn thành.',
      });
    }
  }

  return out;
}
