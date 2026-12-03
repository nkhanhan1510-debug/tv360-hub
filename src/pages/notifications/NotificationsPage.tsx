import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellOff, Check, CheckCheck, ExternalLink, Settings, Trash2 } from 'lucide-react';
import { db, useCollection } from '@/data';
import { useAuth } from '@/auth';
import { Badge, Button, Card, EmptyState, PageHeader, Select, Tabs, Tooltip, useConfirm, useToast } from '@/components/ui';
import { FilterBar, SearchInput, normalizeVN } from '@/components/shared';
import { cn } from '@/lib/cn';
import { addDaysStr, formatVN, localDateStr, weekdayLongVN } from '@/lib/time';
import type { Notification, NotificationType } from '@/types';
import { NOTIFICATION_TYPES, NOTIFICATION_TYPE_LABEL } from '@/features/reminders/prefs';
import { notifTone } from './lib/notifMeta';

type ReadFilter = 'all' | 'unread' | 'read';

const PAGE = 100;
const noonVN = (d: string) => `${d}T12:00:00+07:00`;

export default function NotificationsPage() {
  const { currentStaff } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const all = useCollection('notifications');
  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const [type, setType] = useState<NotificationType | ''>('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const mine = useMemo(
    () => all.filter((n) => n.recipientId === currentStaff?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [all, currentStaff?.id],
  );
  const unreadCount = mine.filter((n) => !n.isRead).length;

  const filtered = useMemo(() => {
    const nq = normalizeVN(q.trim());
    return mine.filter(
      (n) =>
        (readFilter === 'all' || (readFilter === 'unread' ? !n.isRead : n.isRead)) &&
        (!type || n.type === type) &&
        (!nq || normalizeVN(`${n.title} ${n.body ?? ''}`).includes(nq)),
    );
  }, [mine, readFilter, type, q]);

  const groups = useMemo(() => {
    const m = new Map<string, Notification[]>();
    for (const n of filtered.slice(0, limit)) {
      const d = localDateStr(n.createdAt);
      if (!m.has(d)) m.set(d, []);
      m.get(d)!.push(n);
    }
    return [...m.entries()];
  }, [filtered, limit]);

  const typeCounts = useMemo(() => {
    const c = new Map<NotificationType, number>();
    mine.forEach((n) => c.set(n.type, (c.get(n.type) ?? 0) + 1));
    return c;
  }, [mine]);

  const today = localDateStr(new Date());
  const dayLabel = (d: string) =>
    d === today ? 'Hôm nay' : d === addDaysStr(today, -1) ? 'Hôm qua' : `${weekdayLongVN(noonVN(d))}, ${formatVN(noonVN(d), 'dd/MM/yyyy')}`;

  const markRead = (n: Notification, isRead = true) => db.update('notifications', n.id, { isRead });

  const open = (n: Notification) => {
    if (!n.isRead) markRead(n);
    if (n.link) {
      if (/^https?:\/\//.test(n.link)) window.open(n.link, '_blank', 'noopener');
      else navigate(n.link);
    }
  };

  const markAllRead = () => {
    const ids = mine.filter((n) => !n.isRead).map((n) => n.id);
    if (!ids.length) return;
    db.updateMany('notifications', ids, { isRead: true });
    toast.success(`Đã đánh dấu ${ids.length} thông báo là đã đọc`);
  };

  const removeWithConfirm = async (ids: string[], title: string, message: string) => {
    if (!ids.length) return toast.info('Không có thông báo nào để xóa');
    if (!(await confirm({ title, message, danger: true, confirmText: 'Xóa' }))) return;
    db.removeMany('notifications', ids);
    toast.success(`Đã xóa ${ids.length} thông báo`);
  };

  const deleteOld = () => {
    const cutoff = new Date(Date.now() - 30 * 24 * 3_600_000).toISOString();
    const ids = mine.filter((n) => n.isRead && n.createdAt < cutoff).map((n) => n.id);
    void removeWithConfirm(ids, 'Xóa thông báo cũ', `Xóa ${ids.length} thông báo đã đọc cũ hơn 30 ngày?`);
  };

  const deleteRead = () => {
    const ids = mine.filter((n) => n.isRead).map((n) => n.id);
    void removeWithConfirm(ids, 'Xóa thông báo đã đọc', `Xóa toàn bộ ${ids.length} thông báo đã đọc?`);
  };

  return (
    <div>
      <PageHeader
        title="Thông báo"
        description={unreadCount ? `Bạn có ${unreadCount} thông báo chưa đọc` : 'Bạn đã đọc hết thông báo'}
        actions={
          <>
            <Button variant="outline" size="sm" icon={<CheckCheck size={15} />} onClick={markAllRead} disabled={!unreadCount}>
              Đánh dấu đã đọc tất cả
            </Button>
            <Button variant="outline" size="sm" icon={<Trash2 size={15} />} onClick={deleteOld}>
              Xóa cũ (&gt;30 ngày)
            </Button>
            <Button variant="ghost" size="sm" icon={<Trash2 size={15} />} onClick={deleteRead}>
              Xóa đã đọc
            </Button>
            <Button variant="ghost" size="sm" icon={<Settings size={15} />} onClick={() => navigate('/settings?tab=notifications')}>
              Tùy chỉnh
            </Button>
          </>
        }
      >
        <Tabs<ReadFilter>
          value={readFilter}
          onChange={(v) => {
            setReadFilter(v);
            setLimit(PAGE);
          }}
          items={[
            { value: 'all', label: 'Tất cả', count: mine.length },
            { value: 'unread', label: 'Chưa đọc', count: unreadCount },
            { value: 'read', label: 'Đã đọc' },
          ]}
        />
      </PageHeader>

      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Tìm trong thông báo…" />
        <Select
          value={type}
          onChange={(e) => setType(e.target.value as NotificationType | '')}
          placeholder="Tất cả loại"
          options={NOTIFICATION_TYPES.filter((t) => typeCounts.has(t)).map((t) => ({ value: t, label: `${NOTIFICATION_TYPE_LABEL[t]} (${typeCounts.get(t)})` }))}
        />
      </FilterBar>

      {!filtered.length ? (
        <EmptyState
          icon={readFilter === 'unread' ? <BellOff size={32} strokeWidth={1.5} /> : <Bell size={32} strokeWidth={1.5} />}
          title={mine.length ? 'Không có thông báo phù hợp' : 'Chưa có thông báo'}
          description={mine.length ? 'Thử đổi bộ lọc.' : 'Thông báo về phân công, đổi giờ trận, đầu việc… sẽ xuất hiện ở đây.'}
        />
      ) : (
        <div className="space-y-4">
          {groups.map(([day, items]) => (
            <section key={day}>
              <h2 className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">
                {dayLabel(day)} · {items.length}
              </h2>
              <Card className="divide-y divide-border overflow-hidden">
                {items.map((n) => (
                  <div
                    key={n.id}
                    className={cn('group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-bg-muted/60', !n.isRead && 'bg-primary-soft/40')}
                  >
                    <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.isRead ? 'bg-transparent' : 'bg-primary')} />
                    <button className="min-w-0 flex-1 text-left" onClick={() => open(n)}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={notifTone(n.type)} size="sm">
                          {NOTIFICATION_TYPE_LABEL[n.type] ?? n.type}
                        </Badge>
                        <span className="text-xs text-fg-muted">{formatVN(n.createdAt, 'HH:mm')}</span>
                        {n.link && <ExternalLink size={12} className="text-fg-muted opacity-0 group-hover:opacity-100" />}
                      </div>
                      <div className={cn('mt-1 text-sm text-fg', !n.isRead && 'font-semibold')}>{n.title}</div>
                      {n.body && <div className="mt-0.5 whitespace-pre-line break-words text-xs text-fg-muted">{n.body}</div>}
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <Tooltip content={n.isRead ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}>
                        <Button variant="ghost" size="xs" onClick={() => markRead(n, !n.isRead)} aria-label={n.isRead ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}>
                          {n.isRead ? <Bell size={14} /> : <Check size={14} />}
                        </Button>
                      </Tooltip>
                      <Tooltip content="Xóa">
                        <Button variant="ghost" size="xs" onClick={() => db.remove('notifications', n.id)} aria-label="Xóa thông báo">
                          <Trash2 size={14} />
                        </Button>
                      </Tooltip>
                    </div>
                  </div>
                ))}
              </Card>
            </section>
          ))}
          {filtered.length > limit && (
            <div className="flex justify-center">
              <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
                Xem thêm ({filtered.length - limit})
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
