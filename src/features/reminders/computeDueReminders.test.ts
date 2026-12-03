import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/features', () => ({ TASKS_ENABLED: true }));
import type { Assignment, Match, Notification, Staff, Task } from '@/types';
import { fromLocalInput } from '@/lib/time';
import { computeDueReminders, notificationSignature, type ReminderData } from './computeDueReminders';

const base = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
const at = (d: string, t: string) => new Date(fromLocalInput(d, t));

const staff = (id: string, extra: Partial<Staff> = {}): Staff => ({
  ...base,
  id,
  fullName: id,
  displayName: id,
  color: '#000',
  systemRole: 'producer',
  maxMatchesPerWeek: 10,
  status: 'active',
  preferredCompetitionIds: [],
  ...extra,
});

const match = (id: string, startAt: string, extra: Partial<Match> = {}): Match => ({
  ...base,
  id,
  competitionId: 'c1',
  title: `Trận ${id}`,
  startAt,
  durationMin: 105,
  bufferBeforeMin: 15,
  bufferAfterMin: 15,
  channelIds: [],
  platformIds: [],
  requiredStaff: 1,
  priority: 'normal',
  status: 'confirmed',
  source: 'manual',
  ...extra,
});

const asg = (id: string, matchId: string, staffId: string, status: Assignment['status'] = 'published'): Assignment => ({
  ...base,
  id,
  matchId,
  staffId,
  roleId: 'r',
  status,
  hasConflict: false,
});

const task = (id: string, deadlineAt: string, extra: Partial<Task> = {}): Task => ({
  ...base,
  id,
  title: `Việc ${id}`,
  assigneeId: 'a',
  deadlineAt,
  priority: 'normal',
  status: 'todo',
  checklist: [],
  ...extra,
});

const data = (p: Partial<ReminderData> = {}): ReminderData => ({
  staff: [staff('a'), staff('b')],
  matches: [],
  assignments: [],
  competitions: [{ ...base, id: 'c1', sportId: 's', name: 'Premier League', shortName: 'EPL', primaryColor: '#f00', defaultChannelIds: [], defaultPlatformIds: [], licenseStatus: 'active', sortOrder: 0, isActive: true }],
  competitionLinks: [{ ...base, id: 'l1', competitionId: 'c1', title: 'Brand EPL', kind: 'brand_assets', url: 'https://drive/x', isActive: true }],
  tasks: [],
  availabilityConfirmations: [],
  notifications: [],
  ...p,
});

const settings = { reminderHour: 8, reminderBeforeMin: 60 };
const none = new Set<string>();

// 2026-11-12 is a Thursday, 2026-11-14 a Saturday
describe('computeDueReminders — daily summary', () => {
  const d = data({
    matches: [match('m1', fromLocalInput('2026-11-12', '19:00')), match('m2', fromLocalInput('2026-11-13', '01:45')), match('m3', fromLocalInput('2026-11-14', '19:00'))],
    assignments: [asg('x1', 'm1', 'a'), asg('x2', 'm2', 'a'), asg('x3', 'm3', 'a'), asg('x4', 'm1', 'b', 'draft')],
  });

  it('not before reminder hour', () => {
    expect(computeDueReminders(at('2026-11-12', '07:59'), d, settings, none).filter((r) => r.type === 'daily_summary')).toHaveLength(0);
  });

  it('at reminder hour: includes night match, excludes >24h and drafts', () => {
    const r = computeDueReminders(at('2026-11-12', '08:00'), d, settings, none).filter((x) => x.type === 'daily_summary');
    expect(r).toHaveLength(1);
    expect(r[0].recipientId).toBe('a');
    expect(r[0].key).toBe('daily:a:2026-11-12');
    expect(r[0].title).toContain('2 ca');
    expect(r[0].title).toContain('1 trận đêm');
    expect(r[0].body).toContain('rạng sáng');
    expect(r[0].body).not.toContain('Trận m3');
  });

  it('idempotent via sentKeys and via existing notifications', () => {
    const now = at('2026-11-12', '08:01');
    const first = computeDueReminders(now, d, settings, none).filter((x) => x.type === 'daily_summary');
    expect(computeDueReminders(now, d, settings, new Set(first.map((x) => x.key))).filter((x) => x.type === 'daily_summary')).toHaveLength(0);
    const existing: Notification[] = first.map((x, i) => ({ ...base, id: `n${i}`, recipientId: x.recipientId, type: x.type, title: x.title, link: x.link, isRead: true }));
    expect(computeDueReminders(now, { ...d, notifications: existing }, settings, none).filter((x) => x.type === 'daily_summary')).toHaveLength(0);
    expect(notificationSignature(existing[0])).toBe(notificationSignature(first[0]));
  });

  it('respects recipient scope and preferences', () => {
    const now = at('2026-11-12', '09:00');
    expect(computeDueReminders(now, d, settings, none, { recipientIds: ['b'] })).toHaveLength(0);
    expect(computeDueReminders(now, d, settings, none, { isEnabled: (_, t) => t !== 'daily_summary' }).filter((x) => x.type === 'daily_summary')).toHaveLength(0);
  });
});

describe('computeDueReminders — shift reminder', () => {
  // match 20:00, buffer 15 → duty starts 19:45; window = [18:45, 19:45)
  const d = data({ matches: [match('m1', fromLocalInput('2026-11-12', '20:00'))], assignments: [asg('x1', 'm1', 'a')] });
  const shifts = (t: string) => computeDueReminders(at('2026-11-12', t), d, settings, none).filter((r) => r.type === 'shift_reminder');

  it('fires within window only', () => {
    expect(shifts('18:44')).toHaveLength(0);
    const r = shifts('18:50');
    expect(r).toHaveLength(1);
    expect(r[0].link).toBe('/competitions/c1');
    expect(r[0].body).toContain('https://drive/x');
    expect(shifts('19:45')).toHaveLength(0);
  });

  it('skips cancelled matches and removed assignments', () => {
    const d2 = data({ matches: [match('m1', fromLocalInput('2026-11-12', '20:00'), { status: 'cancelled' })], assignments: [asg('x1', 'm1', 'a')] });
    expect(computeDueReminders(at('2026-11-12', '19:00'), d2, settings, none).filter((r) => r.type === 'shift_reminder')).toHaveLength(0);
    const d3 = data({ matches: [match('m1', fromLocalInput('2026-11-12', '20:00'))], assignments: [asg('x1', 'm1', 'a', 'cancelled')] });
    expect(computeDueReminders(at('2026-11-12', '19:00'), d3, settings, none).filter((r) => r.type === 'shift_reminder')).toHaveLength(0);
  });
});

describe('computeDueReminders — Saturday busy reminder', () => {
  const d = data({
    staff: [staff('a'), staff('b'), staff('v', { systemRole: 'viewer' }), staff('off', { status: 'left' })],
    availabilityConfirmations: [{ ...base, id: 'ac', staffId: 'b', weekStart: '2026-11-16', confirmedAt: base.createdAt, isLate: false }],
  });
  const busy = (date: string, t: string) => computeDueReminders(at(date, t), d, settings, none).filter((r) => r.type === 'busy_reminder');

  it('only Saturday from 10:00, only unconfirmed active non-viewer staff', () => {
    expect(busy('2026-11-14', '09:59')).toHaveLength(0);
    expect(busy('2026-11-13', '10:30')).toHaveLength(0);
    const r = busy('2026-11-14', '10:00');
    expect(r.map((x) => x.recipientId)).toEqual(['a']);
    expect(r[0].key).toBe('busy:a:2026-11-16');
  });
});

describe('computeDueReminders — tasks', () => {
  const d = data({
    tasks: [
      task('soon', fromLocalInput('2026-11-12', '11:00')),
      task('later', fromLocalInput('2026-11-12', '13:00')),
      task('over', fromLocalInput('2026-11-12', '09:00')),
      task('done', fromLocalInput('2026-11-12', '09:00'), { status: 'done' }),
      task('stale', fromLocalInput('2026-11-01', '09:00')),
      task('nobody', fromLocalInput('2026-11-12', '10:30'), { assigneeId: null }),
    ],
  });

  it('due soon (≤2h) and overdue (flag on)', () => {
    const r = computeDueReminders(at('2026-11-12', '10:00'), d, settings, none);
    expect(r.filter((x) => x.type === 'task_due').map((x) => x.link)).toEqual([undefined]);
    expect(r.filter((x) => x.type === 'task_overdue').map((x) => x.link)).toEqual([undefined]);
  });
});
