import { useMemo } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Checkbox, Input, Select, useConfirm } from '@/components/ui';
import { useAuth } from '@/auth';
import { db, isSupabaseMode, useCollection } from '@/data';
import { clipsMissingLinks } from '@/features/newsletters';
import type { ContentLink, NewsletterClip } from '@/types';
import { LinksPanel, ownerKey } from '../../matches/components/LinksPanel';
import { byOrder, CLIP_LINK_SLOTS } from '../lib';

interface Props {
  newsletterId: string;
  canEdit: boolean;
  /** Page-level pre-grouped links forwarded to LinksPanel. */
  linksByOwner?: ReadonlyMap<string, ContentLink[]>;
}

export function ClipList({ newsletterId, canEdit, linksByOwner }: Props) {
  const { isManager } = useAuth();
  const confirm = useConfirm();
  const allClips = useCollection('newsletterClips');
  const links = useCollection('contentLinks');
  const staff = useCollection('staff');
  const clips = useMemo(() => allClips.filter((c) => c.newsletterId === newsletterId).sort(byOrder), [allClips, newsletterId]);
  const missing = useMemo(() => new Set(clipsMissingLinks(clips, links).map((c) => c.id)), [clips, links]);
  const options = staff.filter((s) => s.status !== 'left').map((s) => ({ value: s.id, label: s.displayName }));

  const add = () =>
    db.insert('newsletterClips', {
      newsletterId,
      order: clips.length ? clips[clips.length - 1].order + 1 : 0,
      title: `Clip ${clips.length + 1}`,
      assigneeId: null,
      status: 'todo',
    });

  const move = (i: number, dir: -1 | 1) => {
    const a = clips[i];
    const b = clips[i + dir];
    if (!a || !b) return;
    db.update('newsletterClips', a.id, { order: b.order });
    db.update('newsletterClips', b.id, { order: a.order });
  };

  const remove = async (c: NewsletterClip) => {
    if (!(await confirm({ title: 'Xóa clip?', message: `Xóa "${c.title}" và link của clip?`, danger: true }))) return;
    // Supabase: DB trigger cascades content_links. The local adapter does not cascade, so clean up here.
    if (!isSupabaseMode) for (const l of links) if (l.ownerType === 'clip' && l.ownerId === c.id) db.remove('contentLinks', l.id);
    db.remove('newsletterClips', c.id);
  };

  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Clip dọc ({clips.length})</h3>
        {canEdit && (
          <Button size="xs" variant="outline" icon={<Plus size={12} />} onClick={add}>
            Thêm clip
          </Button>
        )}
      </div>
      <div className="space-y-3">
        {clips.map((c, i) => (
          <div key={c.id} data-testid="clip-item" className="rounded-md border border-border p-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Tên clip"
                key={c.title}
                defaultValue={c.title}
                readOnly={!canEdit}
                className="w-48"
                onBlur={(e) => {
                  const title = e.target.value.trim();
                  if (title && title !== c.title) db.update('newsletterClips', c.id, { title });
                }}
              />
              <Select
                aria-label="Người dựng clip"
                value={c.assigneeId ?? ''}
                disabled={!canEdit}
                placeholder="— Chưa phân công —"
                options={options}
                onChange={(e) => db.update('newsletterClips', c.id, { assigneeId: e.target.value || null })}
                className="w-44"
              />
              <Checkbox label="Xong" checked={c.status === 'done'} disabled={!canEdit} onChange={(e) => db.update('newsletterClips', c.id, { status: e.target.checked ? 'done' : 'todo' })} />
              {missing.has(c.id) && <Badge variant="warning">thiếu link</Badge>}
              {canEdit && (
                <span className="ml-auto flex gap-1">
                  <Button size="xs" variant="ghost" aria-label="Lên" disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={14} />
                  </Button>
                  <Button size="xs" variant="ghost" aria-label="Xuống" disabled={i === clips.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={14} />
                  </Button>
                  {isManager && (
                    <Button size="xs" variant="ghost" aria-label="Xóa clip" onClick={() => void remove(c)}>
                      <Trash2 size={14} />
                    </Button>
                  )}
                </span>
              )}
            </div>
            <div className="mt-2">
              <LinksPanel ownerType="clip" ownerId={c.id} slots={CLIP_LINK_SLOTS} title="Link clip" links={linksByOwner ? (linksByOwner.get(ownerKey('clip', c.id)) ?? []) : undefined} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
