import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/features', () => ({ TASKS_ENABLED: false }));

import type { Task } from '@/types';
import { fromLocalInput } from '@/lib/time';
import { computeDueReminders, type ReminderData } from './computeDueReminders';

describe('computeDueReminders — tasks disabled', () => {
  it('emits no task_due / task_overdue reminders', () => {
    const base = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
    const task = {
      ...base,
      id: 't1',
      title: 'x',
      assigneeId: 'a',
      status: 'todo',
      deadlineAt: fromLocalInput('2026-11-12', '11:00'),
    } as unknown as Task;
    const data = { matches: [], assignments: [], competitions: [], competitionLinks: [], availabilityConfirmations: [], staff: [{ ...base, id: 'a', fullName: 'a', displayName: 'a', isActive: true }], tasks: [task], notifications: [], busySlots: [], confirmations: [] } as unknown as ReminderData;
    const r = computeDueReminders(new Date(fromLocalInput('2026-11-12', '10:00')), data, { reminderHour: 8, reminderBeforeMin: 60 } as never, new Set<string>());
    expect(r.filter((x) => x.type === 'task_due' || x.type === 'task_overdue')).toHaveLength(0);
  });
});
