import { Badge, EmptyState } from '@/components/ui';
import { CompetitionAvatar } from '@/components/shared';
import { formatVN } from '@/lib/time';
import type { Competition, ContentLink, ID, Poster, PosterType, Staff } from '@/types';
import { PlatformLinks, Thumb, posterThumb } from '../lib';

export interface PosterListProps {
  posters: Poster[];
  types: Map<ID, PosterType>;
  competitions: Map<ID, Competition>;
  staff: Map<ID, Staff>;
  linksByPoster: Map<ID, ContentLink[]>;
  canEdit: boolean;
  canDelete: (p: Poster) => boolean;
  onEdit: (p: Poster) => void;
  onDelete: (p: Poster) => void;
}

export function PosterGallery({ posters, types, competitions, staff, linksByPoster, canEdit, onEdit }: PosterListProps) {
  if (!posters.length) return <EmptyState title="Chưa có poster" />;
  return (
    <div data-testid="poster-gallery" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {posters.map((p) => {
        const links = linksByPoster.get(p.id) ?? [];
        const type = types.get(p.typeId);
        const comp = p.competitionId ? competitions.get(p.competitionId) : undefined;
        const designer = p.designerId ? staff.get(p.designerId) : undefined;
        return (
          <article key={p.id} className="overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
            <div className="aspect-[4/3] w-full overflow-hidden bg-bg-muted">
              <Thumb url={posterThumb(p, links)} type={type} />
            </div>
            <div className="flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <Badge color={type?.color ?? undefined}>{type?.name ?? '—'}</Badge>
                <PlatformLinks links={links} />
              </div>
              <h3 className="line-clamp-2 text-sm font-semibold">{p.title}</h3>
              <div className="flex items-center gap-2 text-xs text-fg-muted">
                {comp && <CompetitionAvatar competition={comp} size="xs" />}
                <span className="truncate">{comp?.shortName ?? ''}</span>
              </div>
              <div className="flex justify-between text-xs text-fg-muted">
                <span>{designer?.displayName ?? 'Chưa có designer'}</span>
                <span>{formatVN(p.publishDate, 'dd/MM/yyyy')}</span>
              </div>
              {canEdit && (
                <button type="button" onClick={() => onEdit(p)} aria-label={`Sửa ${p.title}`} className="self-start text-xs text-primary hover:underline">
                  Sửa
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
