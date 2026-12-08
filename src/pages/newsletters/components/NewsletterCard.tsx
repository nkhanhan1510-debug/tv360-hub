import { useMemo } from 'react';
import { Badge, Button, Input, Select, useConfirm } from '@/components/ui';
import { isManagerRole } from '@/auth';
import { db, useCollection } from '@/data';
import { isReadyToPublish, newsletterProgress } from '@/features/newsletters';
import { formatVN } from '@/lib/time';
import type { ContentLink, Newsletter, SystemRole } from '@/types';
import { LinksPanel, ownerKey } from '../../matches/components/LinksPanel';
import { canPublishNewsletter, NEWSLETTER_LINK_SLOTS } from '../lib';
import { NewsletterAds } from './NewsletterAds';
import { ClipList } from './ClipList';
import { WorkItems } from './WorkItems';

interface Props {
  newsletter: Newsletter;
  role: SystemRole | null;
  currentStaffId: string;
  canEdit: boolean;
  linksByOwner?: ReadonlyMap<string, ContentLink[]>;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function NewsletterCard({ newsletter: n, role, currentStaffId, canEdit, linksByOwner }: Props) {
  const confirm = useConfirm();
  const tasks = useCollection('newsletterTasks');
  const links = useCollection('contentLinks');
  const types = useCollection('newsletterTypes');
  const progress = useMemo(() => newsletterProgress(n.id, tasks), [n.id, tasks]);
  const typeOptions = types.filter((t) => t.active || t.id === n.typeId).map((t) => ({ value: t.id, label: t.name }));
  const published = n.status === 'published';
  const canPublish = canPublishNewsletter(role, currentStaffId, n.id, tasks);

  const togglePublish = async () => {
    if (published) {
      db.update('newsletters', n.id, { status: 'draft', publishedAt: null });
      return;
    }
    if (!isReadyToPublish(n.id, links)) {
      const ok = await confirm({
        title: 'Chưa có link ngang',
        message: 'Bản tin chưa có link ngang (YouTube/Facebook). Vẫn đánh dấu đã public?',
        confirmText: 'Vẫn public',
      });
      if (!ok) return;
    }
    db.update('newsletters', n.id, { status: 'published', publishedAt: new Date().toISOString() });
  };

  return (
    <article data-testid="newsletter-card" className="space-y-3 rounded-lg border border-border bg-surface p-3">
      <NewsletterAds newsletterId={n.id} canEdit={canEdit && isManagerRole(role)} />
      <header className="flex flex-wrap items-center gap-2">
        <Input
          type="time"
          aria-label="Giờ bản tin"
          key={n.time}
          defaultValue={n.time}
          readOnly={!canEdit}
          className="w-28"
          onBlur={(e) => TIME_RE.test(e.target.value) && e.target.value !== n.time && db.update('newsletters', n.id, { time: e.target.value })}
        />
        <Select aria-label="Loại bản tin" value={n.typeId ?? ''} disabled={!canEdit} placeholder="Chọn loại" options={typeOptions} onChange={(e) => db.update('newsletters', n.id, { typeId: e.target.value || null })} className="w-44" />
        <Input
          aria-label="Tiêu đề"
          key={n.title ?? ''}
          defaultValue={n.title ?? ''}
          readOnly={!canEdit}
          placeholder="Tiêu đề bản tin"
          className="min-w-48 flex-1"
          onBlur={(e) => e.target.value !== (n.title ?? '') && db.update('newsletters', n.id, { title: e.target.value.trim() || null })}
        />
        <Badge variant={published ? 'success' : 'default'}>{published ? `Đã public${n.publishedAt ? ' ' + formatVN(n.publishedAt, 'dd/MM HH:mm') : ''}` : 'Nháp'}</Badge>
        {canPublish && (
          <Button size="sm" variant={published ? 'outline' : 'primary'} onClick={() => void togglePublish()}>
            {published ? 'Bỏ public' : 'Đã public'}
          </Button>
        )}
      </header>
      <div className="flex items-center gap-2 text-xs text-fg-muted">
        <div className="h-1.5 flex-1 overflow-hidden rounded bg-bg-muted" role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-primary" style={{ width: `${progress.pct}%` }} />
        </div>
        {progress.done}/{progress.total}
      </div>
      <WorkItems newsletter={n} canEdit={canEdit} currentStaffId={currentStaffId} />
      <LinksPanel ownerType="newsletter" ownerId={n.id} slots={NEWSLETTER_LINK_SLOTS} title="Link bản ngang" links={linksByOwner ? (linksByOwner.get(ownerKey('newsletter', n.id)) ?? []) : undefined} />
      <ClipList newsletterId={n.id} canEdit={canEdit} linksByOwner={linksByOwner} />
    </article>
  );
}
