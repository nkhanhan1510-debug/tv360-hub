import { useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth';
import { Button, PageHeader, Tabs } from '@/components/ui';
import { useCollection } from '@/data';
import { ensureDay, nextDay, prevDay, todayVN } from '@/features/newsletters';
import { addDaysStr, formatVN, fromLocalInput, weekLabel, weekStart } from '@/lib/time';
import type { DateStr } from '@/types';
import { AssignmentGrid } from './components/AssignmentGrid';
import { groupLinksByOwner } from '../matches/components/LinksPanel';
import { NewsletterCard } from './components/NewsletterCard';
import { byTime, canEditNewsletters } from './lib';

type Tab = 'day' | 'week';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function NewslettersPage() {
  const { currentStaff, role } = useAuth();
  const [params, setParams] = useSearchParams();
  const newsletters = useCollection('newsletters');
  const canEdit = canEditNewsletters(role);

  const rawDate = params.get('date') ?? '';
  const date: DateStr = DATE_RE.test(rawDate) ? rawDate : todayVN();
  const tab: Tab = params.get('tab') === 'week' ? 'week' : 'day';

  const setParam = (patch: Record<string, string>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );

  // Lazily create the day's newsletters (non-viewers only: viewers cannot insert).
  useEffect(() => {
    if (tab === 'day' && canEdit) ensureDay(date);
  }, [tab, date, canEdit]);

  const allLinks = useCollection('contentLinks');
  const linksByOwner = useMemo(() => groupLinksByOwner(allLinks), [allLinks]);
  const dayList = useMemo(() => newsletters.filter((n) => n.date === date).sort(byTime), [newsletters, date]);
  const wkStart = weekStart(fromLocalInput(date, '12:00'));
  const unit = tab === 'week' ? 'Tuần' : 'Ngày';
  const step = (dir: -1 | 1) => setParam({ date: tab === 'week' ? addDaysStr(date, 7 * dir) : dir < 0 ? prevDay(date) : nextDay(date) });

  return (
    <div>
      <PageHeader
        title="Bản tin"
        description="Lịch bản tin, đầu việc và clip dọc"
        actions={
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" aria-label={`${unit} trước`} onClick={() => step(-1)}>
              <ChevronLeft size={14} />
            </Button>
            <Button size="sm" variant="outline" onClick={() => setParam({ date: '' })}>
              Hôm nay
            </Button>
            <Button size="sm" variant="outline" aria-label={`${unit} sau`} onClick={() => step(1)}>
              <ChevronRight size={14} />
            </Button>
            <span data-testid="day-label" className="ml-2 text-sm font-medium">
              {tab === 'week' ? weekLabel(wkStart) : formatVN(fromLocalInput(date, '12:00'), 'EEEE dd/MM/yyyy')}
            </span>
          </div>
        }
      >
        <Tabs<Tab>
          value={tab}
          onChange={(v) => setParam({ tab: v === 'week' ? 'week' : '' })}
          items={[
            { value: 'day', label: 'Ngày' },
            { value: 'week', label: 'Phân công tuần' },
          ]}
        />
      </PageHeader>

      {tab === 'week' ? (
        <AssignmentGrid weekStartDate={wkStart} onOpenDay={(d) => setParam({ date: d, tab: '' })} />
      ) : dayList.length === 0 ? (
        <p className="text-sm text-fg-muted">Chưa có bản tin trong ngày này.</p>
      ) : (
        <div className="space-y-4">
          {dayList.map((n) => (
            <NewsletterCard key={n.id} newsletter={n} role={role} currentStaffId={currentStaff?.id ?? ''} canEdit={canEdit} linksByOwner={linksByOwner} />
          ))}
        </div>
      )}
    </div>
  );
}
