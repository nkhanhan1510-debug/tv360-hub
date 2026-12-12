import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/auth';
import { Checkbox } from '@/components/ui';
import { db, useCollection, useSettings } from '@/data';
import { NEWSLETTER_TASK_KINDS, newsletterInterval } from '@/features/newsletters';
import { checkStaffSlot } from '@/lib/conflicts';
import { formatVN } from '@/lib/time';
import type { Newsletter, NewsletterTask } from '@/types';
import { primaryTask, TASK_LABEL, tasksOfKind } from '../lib';
import { RoleStaffPicker } from './RoleStaffPicker';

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
  const pickerAll = useMemo(() => staff.filter((s) => s.status !== 'left').map((s) => ({ id: s.id, name: s.displayName })), [staff]);
  const coreIds = settings.newsletter?.coreStaffIds;
  const pickerCore = useMemo(() => (coreIds ?? []).map((id) => pickerAll.find((s) => s.id === id)).filter((s): s is { id: string; name: string } => !!s), [coreIds, pickerAll]);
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


  const toggleDone = (task: NewsletterTask, checked: boolean) =>
    db.update('newsletterTasks', task.id, checked ? { doneAt: new Date().toISOString(), doneBy: currentStaffId } : { doneAt: null, doneBy: null });

  const warnings = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of mine) {
      const list = t.staffId ? issuesByTask.get(`${t.id}:${t.staffId}`) : undefined;
      if (list?.length) m.set(t.id, list.map((i) => i.message).join('; '));
    }
    return m;
  }, [mine, issuesByTask]);

  return (
    <ul className="space-y-2" aria-label="Đầu việc">
      {NEWSLETTER_TASK_KINDS.map((kind) => {
        const task = primaryTask(mine, kind);
        if (!task) return null;
        const people = tasksOfKind(mine, kind).filter((t) => t.staffId);
        const who = task.doneBy ? staffMap.get(task.doneBy)?.displayName : null;
        return (
          <li key={kind} className="rounded-md border border-border px-2 py-1.5">
            <div className="flex flex-wrap items-start gap-2">
              <Checkbox label={TASK_LABEL[kind]} checked={!!task.doneAt} disabled={!canEdit} onChange={(e) => toggleDone(task, e.target.checked)} className="w-40" />
              {isManager ? (
                <RoleStaffPicker
                  newsletterId={newsletter.id}
                  kind={kind}
                  tasks={mine}
                  core={pickerCore}
                  all={pickerAll}
                  warnings={warnings}
                  label={TASK_LABEL[kind]}
                  missing={!people.length && newsletter.status !== 'published'}
                />
              ) : (
                <span className="text-sm">{people.map((t) => staffMap.get(t.staffId as string)?.displayName ?? '?').join(', ') || '—'}</span>
              )}
              {task.doneAt && (
                <span className="text-xs text-fg-muted">
                  {who ?? '—'} · {formatVN(task.doneAt, 'dd/MM HH:mm')}
                </span>
              )}
            </div>
            {[...people].map((t) => warnings.get(t.id)).filter(Boolean).map((msg, idx) => (
              <div key={idx} role="status" className="mt-1 flex items-center gap-1 text-xs text-warning">
                <AlertTriangle size={12} /> {msg}
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
