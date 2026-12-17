import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, LayoutGrid, List, Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth';
import { Button, PageHeader, Select, useConfirm } from '@/components/ui';
import { db, useCollection } from '@/data';
import { filterPosters, resultPosters } from '@/features/posters';
import { formatVN } from '@/lib/time';
import type { ContentLink, ID, Poster } from '@/types';
import { PosterFormDrawer } from './components/PosterFormDrawer';
import { PosterGallery } from './components/PosterGallery';
import { PosterTable } from './components/PosterTable';
import { isSafeHttps } from './lib';
import { MatchTitle } from '@/features/teamLogos';

type View = 'gallery' | 'table';

export default function PostersPage() {
  const { currentStaff, role, isManager } = useAuth();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const posters = useCollection('posters');
  const posterTypes = useCollection('posterTypes');
  const competitions = useCollection('competitions');
  const staff = useCollection('staff');
  const links = useCollection('contentLinks');
  const matches = useCollection('matches');
  const [editing, setEditing] = useState<Poster | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const canEdit = !!role && role !== 'viewer';
  const canDelete = (p: Poster) => isManager || (!!currentStaff && p.createdBy === currentStaff.id);

  const view: View = params.get('view') === 'table' ? 'table' : 'gallery';
  const typeId = params.get('type') ?? '';
  const competitionId = params.get('competition') ?? '';
  const designerId = params.get('designer') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';

  const setParam = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const filtered = useMemo(
    () => [...filterPosters(posters, { typeId, competitionId, designerId, from, to })].sort((a, b) => b.publishDate.localeCompare(a.publishDate)),
    [posters, typeId, competitionId, designerId, from, to],
  );
  const results = useMemo(() => resultPosters(links, matches, { competitionId, from, to }), [links, matches, competitionId, from, to]);

  const typeMap = useMemo(() => new Map(posterTypes.map((t) => [t.id, t])), [posterTypes]);
  const compMap = useMemo(() => new Map(competitions.map((c) => [c.id, c])), [competitions]);
  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const linksByPoster = useMemo(() => {
    const m = new Map<ID, ContentLink[]>();
    for (const l of links) if (l.ownerType === 'poster') m.set(l.ownerId, [...(m.get(l.ownerId) ?? []), l]);
    return m;
  }, [links]);

  const deepId = params.get('id');
  useEffect(() => {
    if (!deepId) return;
    const p = posters.find((x) => x.id === deepId);
    if (p) {
      setEditing(p);
      setFormOpen(true);
    }
  }, [deepId, posters]);

  const openForm = (p: Poster | null) => {
    setEditing(p);
    setFormOpen(true);
  };

  const onDelete = async (p: Poster) => {
    if (!(await confirm({ title: 'Xóa poster?', message: `Xóa "${p.title}" và các link đăng?`, danger: true }))) return;
    for (const l of linksByPoster.get(p.id) ?? []) db.remove('contentLinks', l.id);
    db.remove('posters', p.id);
  };

  const listProps = { posters: filtered, types: typeMap, competitions: compMap, staff: staffMap, linksByPoster, canEdit, canDelete, onEdit: openForm, onDelete };

  return (
    <div>
      <PageHeader
        title="Poster"
        description="Poster thiết kế và link đăng trên các nền tảng"
        actions={
          <>
            <div className="flex gap-1">
              <Button size="sm" variant={view === 'gallery' ? 'primary' : 'outline'} icon={<LayoutGrid size={14} />} onClick={() => setParam('view', '')}>
                Thư viện
              </Button>
              <Button size="sm" variant={view === 'table' ? 'primary' : 'outline'} icon={<List size={14} />} onClick={() => setParam('view', 'table')}>
                Bảng
              </Button>
            </div>
            {canEdit && (
              <Button size="sm" icon={<Plus size={14} />} onClick={() => openForm(null)}>
                Thêm poster
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-end gap-2">
          <Select aria-label="Lọc loại" value={typeId} onChange={(e) => setParam('type', e.target.value)} placeholder="Mọi loại" options={posterTypes.map((t) => ({ value: t.id, label: t.name }))} />
          <Select aria-label="Lọc giải" value={competitionId} onChange={(e) => setParam('competition', e.target.value)} placeholder="Mọi giải" options={competitions.map((c) => ({ value: c.id, label: c.shortName || c.name }))} />
          <Select aria-label="Lọc designer" value={designerId} onChange={(e) => setParam('designer', e.target.value)} placeholder="Mọi designer" options={staff.map((s) => ({ value: s.id, label: s.displayName }))} />
          <input type="date" aria-label="Từ ngày" className="field" value={from} onChange={(e) => setParam('from', e.target.value)} />
          <input type="date" aria-label="Đến ngày" className="field" value={to} onChange={(e) => setParam('to', e.target.value)} />
        </div>
      </PageHeader>

      {view === 'table' ? <PosterTable {...listProps} /> : <PosterGallery {...listProps} />}

      <section data-testid="result-posters" className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Poster kết quả (từ trận)</h2>
        {results.length === 0 ? (
          <p className="text-xs text-fg-muted">Chưa có poster kết quả.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
            {results.map(({ link, match }) => (
              <li key={link.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="truncate">
                  <MatchTitle match={match} size="xs" /> <span className="text-xs text-fg-muted">· {formatVN(match.startAt, 'dd/MM/yyyy')}</span>
                </span>
                {isSafeHttps(link.url) && (
                  <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                    Mở link <ExternalLink size={12} />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit && <PosterFormDrawer open={formOpen} poster={editing} currentStaffId={currentStaff?.id ?? ''} onClose={() => setFormOpen(false)} />}
    </div>
  );
}
