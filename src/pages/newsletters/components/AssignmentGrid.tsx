import { useMemo } from 'react';
import { useCollection } from '@/data';
import { NEWSLETTER_TASK_KINDS } from '@/features/newsletters';
import { formatVN, fromLocalInput, weekDays } from '@/lib/time';
import type { DateStr } from '@/types';
import { byTime, TASK_LABEL } from '../lib';

interface Props {
  weekStartDate: DateStr;
  onOpenDay: (date: DateStr) => void;
}

export function AssignmentGrid({ weekStartDate, onOpenDay }: Props) {
  const newsletters = useCollection('newsletters');
  const tasks = useCollection('newsletterTasks');
  const staff = useCollection('staff');
  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s.displayName])), [staff]);
  const days = useMemo(() => new Set(weekDays(weekStartDate)), [weekStartDate]);
  const rows = useMemo(() => newsletters.filter((n) => days.has(n.date)).sort(byTime), [newsletters, days]);

  if (!rows.length) return <p data-testid="assignment-grid" className="text-sm text-fg-muted">Chưa có bản tin nào trong tuần này.</p>;
  return (
    <div data-testid="assignment-grid" className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-fg-muted">
            <th className="px-3 py-2">Bản tin</th>
            {NEWSLETTER_TASK_KINDS.map((k) => (
              <th key={k} className="px-3 py-2">{TASK_LABEL[k]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => (
            <tr key={n.id} className="border-b border-border last:border-0">
              <td className="whitespace-nowrap px-3 py-2">
                {formatVN(fromLocalInput(n.date, n.time), 'EEE dd/MM')} {n.time}
              </td>
              {NEWSLETTER_TASK_KINDS.map((k) => {
                const t = tasks.find((x) => x.newsletterId === n.id && x.kind === k);
                const name = t?.staffId ? staffMap.get(t.staffId) : null;
                return (
                  <td key={k} className="px-1 py-1">
                    <button type="button" onClick={() => onOpenDay(n.date)} className="w-full rounded px-2 py-1 text-left hover:bg-bg-muted">
                      {name ?? <span className="text-fg-muted">—</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
