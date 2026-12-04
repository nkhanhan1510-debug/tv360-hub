import { Undo2 } from 'lucide-react';
import { useAuth } from '@/auth';
import { StaffAvatar } from '@/components/shared';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Table, TBody, TD, TH, THead, TR, useConfirm, useToast } from '@/components/ui';
import { useCollection } from '@/data';
import { formatVN } from '@/lib/time';
import { canUndo, undoImport } from './commit';

const SOURCE_LABEL: Record<string, string> = { xlsx: 'Excel', csv: 'CSV', gsheet: 'Google Sheet', paste: 'Dán dữ liệu' };

export function ImportHistory() {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const batches = useCollection('importBatches');
  const sorted = [...batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const undo = async (id: string, name: string, n: number) => {
    const ok = await confirm({
      title: 'Hoàn tác lần import?',
      message: `Xóa ${n} trận đã tạo từ "${name}" cùng phân công, đầu việc; khôi phục các trận đã cập nhật. Không thể làm lại.`,
      danger: true,
      confirmText: 'Hoàn tác',
    });
    if (!ok) return;
    try {
      const r = await undoImport(id);
      toast.success('Đã hoàn tác import', `Xóa ${r.removedMatches} trận, khôi phục ${r.restored} trận`);
    } catch (e) {
      toast.error('Không thể hoàn tác', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Card>
      <CardHeader title="Lịch sử import" description="Có thể hoàn tác trong vòng 24 giờ sau khi import." />
      <CardBody className="p-0">
        {sorted.length === 0 ? (
          <EmptyState className="m-4" title="Chưa có lần import nào" />
        ) : (
          <Table wrapperClassName="rounded-none border-0">
            <THead>
              <TR>
                <TH>Thời gian</TH>
                <TH>File / nguồn</TH>
                <TH>Người import</TH>
                <TH>Kết quả</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {sorted.map((b) => (
                <TR key={b.id} className={b.revertedAt ? 'opacity-60' : undefined}>
                  <TD className="whitespace-nowrap">{formatVN(b.createdAt)}</TD>
                  <TD>
                    <div className="font-medium">{b.fileName}</div>
                    <div className="text-xs text-fg-muted">{SOURCE_LABEL[b.source] ?? b.source}</div>
                  </TD>
                  <TD>{b.createdBy ? <StaffAvatar staffId={b.createdBy} size="xs" showName /> : '—'}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant="success">{b.stats.created} tạo mới</Badge>
                      {b.stats.updated > 0 && <Badge variant="info">{b.stats.updated} cập nhật</Badge>}
                      {b.stats.skipped > 0 && <Badge>{b.stats.skipped} bỏ qua</Badge>}
                      {b.stats.conflicts > 0 && <Badge variant="danger">{b.stats.conflicts} xung đột</Badge>}
                      {b.revertedAt && <Badge variant="outline">Đã hoàn tác {formatVN(b.revertedAt, 'HH:mm dd/MM')}</Badge>}
                    </div>
                  </TD>
                  <TD className="text-right">
                    {can('import') && canUndo(b) && (
                      <Button size="xs" variant="outline" icon={<Undo2 size={13} />} onClick={() => undo(b.id, b.fileName, b.createdMatchIds?.length ?? 0)}>
                        Hoàn tác
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </CardBody>
    </Card>
  );
}
