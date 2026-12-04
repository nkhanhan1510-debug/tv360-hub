import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/auth';
import { Checkbox, Select } from '@/components/ui';
import { db, useCollection, useSettings } from '@/data';
import { NEWSLETTER_TASK_KINDS, newsletterInterval } from '@/features/newsletters';
import { checkStaffSlot } from '@/lib/conflicts';
import { formatVN } from '@/lib/time';
import type { Newsletter, NewsletterTask } from '@/types';
import { setTaskStaff, STAFF_NONE_LABEL, TASK_LABEL } from '../lib';

interface Props {
  newsletter: Newsletter;
  canEdit: boolean;
  currentStaffId: string;
}

export function WorkItems({ newsletter, canEdit, currentStaffId }: Props) {
  const { isManager } = useAuth();
  const allTasks = useCollection('newsletterTasks');
  const newsletters = useCollection('newsletters');
  const busySlots = useCollection('busySlots');
  const matches = useCollection('matches');
  const assignments = useCollection('assignments');
  const staff = useCollection('staff');
  const settings = useSettings();
  const durationMin = settings.newsletter?.durationMin ?? 60;
  const shiftMinutes = settings.newsletter?.shiftMinutes;
  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const options = useMemo(() => staff.filter((s) => s.status !== 'left').map((s) => ({ value: s.id, label: s.displayName })), [staff]);
  const mine = allTasks.filter((t) => t.newsletterId === newsletter.id);

  const issuesByTask = useMemo(() => {
    const interval = newsletterInterval(newsletter, durationMin);
    const m = new Map<string, ReturnType<typeof checkStaffSlot>>();
    for (const t of allTasks) {
      if (t.newsletterId !== newsletter.id || !t.staffId) continue;
      m.set(`${t.id}:${t.staffId}`, checkStaffSlot({ staffId: t.staffId, interval, newsletter, busySlots, newsletters, tasks: allTasks, excludeId: newsletter.id, durationMin, matches, assignments, maxParallelMatches: settings.maxParallelMatches, shiftMinutes }));
    }
    return m;
  }, [allTasks, busySlots, newsletters, newsletter, durationMin, matches, assignments, settings.maxParallelMatches, shiftMinutes]);

  const setStaff = (task: NewsletterTask, value: string) => {
    const staffId = value || null;
    setTaskStaff(newsletter.id, task.kind, staffId, task);
  };

  const toggleDone = (task: NewsletterTask, checked: boolean) =>
    db.update('newsletterTasks', task.id, checked ? { doneAt: new Date().toISOString(), doneBy: currentStaffId } : { doneAt: null, doneBy: null });

  return (
    <ul className="space-y-2" aria-label="Đầu việc">
      {NEWSLETTER_TASK_KINDS.map((kind) => {
        const task = mine.find((t) => t.kind === kind);
        if (!task) return null;
        const issues = task.staffId ? (issuesByTask.get(`${task.id}:${task.staffId}`) ?? []) : [];
        const who = task.doneBy ? staffMap.get(task.doneBy)?.displayName : null;
        return (
          <li key={kind} className="rounded-md border border-border px-2 py-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Checkbox
                label={TASK_LABEL[kind]}
                checked={!!task.doneAt}
                disabled={!canEdit}
                onChange={(e) => toggleDone(task, e.target.checked)}
                className="w-40"
              />
              <Select
                aria-label={`Người ${TASK_LABEL[kind]}`}
                value={task.staffId ?? ''}
                disabled={!isManager}
                placeholder={STAFF_NONE_LABEL}
                options={options}
                onChange={(e) => setStaff(task, e.target.value)}
                className="w-48"
              />
              {task.doneAt && (
                <span className="text-xs text-fg-muted">
                  {who ?? '—'} · {formatVN(task.doneAt, 'dd/MM HH:mm')}
                </span>
              )}
            </div>
            {issues.map((i, idx) => (
              <div key={idx} role="status" className="mt-1 flex items-center gap-1 text-xs text-warning">
                <AlertTriangle size={12} /> {i.message}
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
