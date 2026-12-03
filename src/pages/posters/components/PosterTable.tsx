import { Pencil, Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState, TBody, TD, TH, THead, TR, Table } from '@/components/ui';
import { CompetitionAvatar } from '@/components/shared';
import { formatVN } from '@/lib/time';
import { PlatformLinks, Thumb, posterThumb } from '../lib';
import type { PosterListProps } from './PosterGallery';

export function PosterTable({ posters, types, competitions, staff, linksByPoster, canEdit, canDelete, onEdit, onDelete }: PosterListProps) {
  if (!posters.length) return <EmptyState title="Chưa có poster" />;
  return (
    <div data-testid="poster-table">
      <Table>
        <THead>
          <TR>
            <TH>Ảnh</TH>
            <TH>Tiêu đề</TH>
            <TH>Loại</TH>
            <TH>Giải</TH>
            <TH>Designer</TH>
            <TH>Ngày đăng</TH>
            <TH>Link</TH>
            <TH />
          </TR>
        </THead>
        <TBody>
          {posters.map((p) => {
            const links = linksByPoster.get(p.id) ?? [];
            const type = types.get(p.typeId);
            const comp = p.competitionId ? competitions.get(p.competitionId) : undefined;
            return (
              <TR key={p.id}>
                <TD>
                  <div className="h-10 w-14 overflow-hidden rounded">
                    <Thumb url={posterThumb(p, links)} type={type} />
                  </div>
                </TD>
                <TD className="font-medium">{p.title}</TD>
                <TD>
                  <Badge color={type?.color ?? undefined}>{type?.name ?? '—'}</Badge>
                </TD>
                <TD>
                  {comp ? (
                    <span className="inline-flex items-center gap-2">
                      <CompetitionAvatar competition={comp} size="xs" />
                      {comp.shortName}
                    </span>
                  ) : (
                    '—'
                  )}
                </TD>
                <TD>{(p.designerId && staff.get(p.designerId)?.displayName) || '—'}</TD>
                <TD>{formatVN(p.publishDate, 'dd/MM/yyyy')}</TD>
                <TD>
                  <PlatformLinks links={links} />
                </TD>
                <TD>
                  <div className="flex justify-end gap-1">
                    {canEdit && (
                      <Button size="xs" variant="ghost" icon={<Pencil size={12} />} onClick={() => onEdit(p)} aria-label={`Sửa ${p.title}`}>
                        Sửa
                      </Button>
                    )}
                    {canDelete(p) && (
                      <Button size="xs" variant="ghost" icon={<Trash2 size={12} />} onClick={() => onDelete(p)} aria-label={`Xóa ${p.title}`}>
                        Xóa
                      </Button>
                    )}
                  </div>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
