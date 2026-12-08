import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, EmptyState, StatCard, Table, TBody, TD, TH, THead, TR } from '@/components/ui';
import { filterByMonth, formatMSS, type ProductRow } from '@/features/products';
import type { Newsletter, NewsletterClip } from '@/types';
import { formatTotal, sourceHref, totalsByCategory } from './shared';

interface Props {
  rows: readonly ProductRow[];
  month: string;
  staffId: string | null;
  newsletters: readonly Newsletter[];
  clips: readonly NewsletterClip[];
}

export function MyTab({ rows, month, staffId, newsletters, clips }: Props) {
  const navigate = useNavigate();
  const mine = useMemo(() => filterByMonth(rows.filter((r) => !!staffId && r.staffId === staffId), month), [rows, month, staffId]);
  const totals = useMemo(() => totalsByCategory(mine), [mine]);

  if (mine.length === 0) return <EmptyState title="Chưa có sản phẩm trong tháng này" />;
  return (
    <div className="space-y-4" data-testid="my-tab">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Tổng sản phẩm" value={mine.length} />
        {totals.map((t) => (
          <StatCard key={t.name} label={t.name} value={t.count} hint={t.durationSec ? formatTotal(t.durationSec) : undefined} />
        ))}
      </div>
      <Card>
        <Table>
          <THead>
            <TR>
              <TH>Hạng mục</TH>
              <TH>Tiêu đề</TH>
              <TH>Thời lượng</TH>
              <TH>Ngày public</TH>
            </TR>
          </THead>
          <TBody>
            {mine.map((r) => (
              <TR key={r.linkId} className="cursor-pointer" onClick={() => navigate(sourceHref(r, newsletters, clips))}>
                <TD>{r.categoryName}</TD>
                <TD>{r.title}</TD>
                <TD>{r.isVideo ? formatMSS(r.durationSec) : ''}</TD>
                <TD>{r.publishedAt ?? ''}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
