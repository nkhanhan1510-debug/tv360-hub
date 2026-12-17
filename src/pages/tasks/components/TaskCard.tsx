import { AlarmClock, CheckSquare, ExternalLink, Link2 } from 'lucide-react';
import { Badge } from '@/components/ui';
import { CompetitionBadge, StaffAvatar } from '@/components/shared';
import { formatVN } from '@/lib/time';
import { cn } from '@/lib/cn';
import type { Match, Task, TaskType } from '@/types';
import { TASK_PRIORITY_LABEL } from '@/types';
import { isTaskOverdue } from '../taskActions';
import { MatchTitle } from '@/features/teamLogos';

export const PRIORITY_VARIANT = { low: 'outline', normal: 'default', high: 'warning', urgent: 'danger' } as const;

export function DeadlineText({ task, className }: { task: Task; className?: string }) {
  if (!task.deadlineAt) return <span className={cn('text-xs text-fg-muted', className)}>Chưa có hạn</span>;
  const overdue = isTaskOverdue(task);
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs', overdue ? 'font-semibold text-danger' : 'text-fg-muted', className)}>
      <AlarmClock size={12} />
      {formatVN(task.deadlineAt, 'HH:mm dd/MM')}
      {overdue && ' · Quá hạn'}
    </span>
  );
}

export function TaskCard({
  task,
  match,
  type,
  onOpen,
  dragging,
  showMatch = true,
}: {
  task: Task;
  match?: Match;
  type?: TaskType;
  onOpen: () => void;
  dragging?: boolean;
  showMatch?: boolean;
}) {
  const overdue = isTaskOverdue(task);
  const done = task.checklist?.filter((c) => c.done).length ?? 0;
  const total = task.checklist?.length ?? 0;
  return (
    <div
      onClick={onOpen}
      className={cn(
        'cursor-pointer rounded-md border bg-surface p-2.5 text-left shadow-sm transition-shadow hover:shadow-md',
        overdue ? 'border-danger/60 bg-danger-soft/40' : 'border-border',
        dragging && 'rotate-1 shadow-lg ring-2 ring-primary/40',
      )}
      style={{ borderLeftWidth: 3, borderLeftColor: type?.color ?? undefined }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className={cn('text-sm font-medium leading-snug', task.status === 'skipped' && 'line-through opacity-60')}>{task.title}</div>
        <StaffAvatar staffId={task.assigneeId} size="xs" />
      </div>
      {showMatch && match && <MatchTitle match={match} block size="xs" className="mt-0.5 text-xs text-fg-muted" />}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {task.competitionId && <CompetitionBadge competitionId={task.competitionId} />}
        {task.priority !== 'normal' && (
          <Badge variant={PRIORITY_VARIANT[task.priority]}>{TASK_PRIORITY_LABEL[task.priority]}</Badge>
        )}
        <DeadlineText task={task} />
        {total > 0 && (
          <span className={cn('inline-flex items-center gap-0.5 text-xs', done === total ? 'text-success' : 'text-fg-muted')}>
            <CheckSquare size={12} />
            {done}/{total}
          </span>
        )}
        {task.assetUrl && (
          <a
            href={task.assetUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-0.5 text-xs text-primary hover:underline"
            title="Mở link sản phẩm"
          >
            <Link2 size={12} />
            Drive
            <ExternalLink size={10} />
          </a>
        )}
      </div>
    </div>
  );
}
