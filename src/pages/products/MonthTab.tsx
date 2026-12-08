import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Button, Card, CardHeader, EmptyState, Select, Table, TBody, TD, TH, THead, TR, useToast } from '@/components/ui';
import { filterByMonth, type ProductRow } from '@/features/products';
import { PasteImageButton } from '@/components/shared';
import { db } from '@/data';
import { LINK_THUMB_BUCKET, uploadImage } from '@/lib/imageUpload';
import type { Newsletter, NewsletterClip } from '@/types';
import { exportDoiSoat, type ImageError } from './exportDoiSoat';
import { ImageErrorsDialog } from './ImageErrorsDialog';
import { formatTotal, MISSING_LABEL, sourceHref } from './shared';

interface Props {
  rows: readonly ProductRow[];
  month: string;
  newsletters?: readonly Newsletter[];
  clips?: readonly NewsletterClip[];
}

async function saveManualThumb(linkId: string, file: File) {
  const thumbnailUrl = await uploadImage(file, 'manual/products', linkId, LINK_THUMB_BUCKET);
  db.update('contentLinks', linkId, { thumbnailUrl, thumbSource: 'manual', fetchedAt: new Date().toISOString(), fetchError: null });
}

const NONE = 'Chưa rõ';

export function MonthTab({ rows, month, newsletters = [], clips = [] }: Props) {
  const toast = useToast();
  const [member, setMember] = useState('');
  const [category, setCategory] = useState('');
  const [perMember, setPerMember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imageErrors, setImageErrors] = useState<ImageError[]>([]);

  const monthRows = useMemo(() => filterByMonth(rows, month), [rows, month]);
  const members = useMemo(() => [...new Set(monthRows.map((r) => r.staffName || NONE))].sort(), [monthRows]);
  const categories = useMemo(() => [...new Set(monthRows.map((r) => r.categoryName))].sort(), [monthRows]);
  const filtered = useMemo(
    () => monthRows.filter((r) => (!member || (r.staffName || NONE) === member) && (!category || r.categoryName === category)),
    [monthRows, member, category],
  );

  const matrix = useMemo(() => {
    const cats = [...new Set(filtered.map((r) => r.categoryName))].sort();
    const people = [...new Set(filtered.map((r) => r.staffName || NONE))].sort();
    const cell = (p: string, c: string) => filtered.filter((r) => (r.staffName || NONE) === p && r.categoryName === c).length;
    const dur = (p: string) => filtered.filter((r) => (r.staffName || NONE) === p && r.isVideo).reduce((s, r) => s + (r.durationSec ?? 0), 0);
    return { cats, people, cell, dur };
  }, [filtered]);
  const totalDur = filtered.filter((r) => r.isVideo).reduce((s, r) => s + (r.durationSec ?? 0), 0);
  const incomplete = filtered.filter((r) => r.missing.length > 0);

  const runExport = async (ignoreImageErrors: boolean, subset?: readonly ProductRow[]) => {
    setBusy(true);
    try {
      const res = await exportDoiSoat({ month, rows: subset ?? filtered, perMember, ignoreImageErrors });
      setImageErrors(res.exported ? [] : res.imageErrors);
    } catch {
      toast.error('Xuất file thất bại');
    } finally {
      setBusy(false);
    }
  };
  const onExport = () => runExport(false);
  const failedIds = new Set(imageErrors.map((e) => e.linkId));
  /** re-check: rows are read fresh from the DB (pasted images update thumbnailUrl) */
  const onRetry = async () => {
    setBusy(true);
    try {
      const { prefetchImages } = await import('./exportDoiSoat');
      const fresh = db.list('contentLinks');
      const subset = filtered.filter((r) => failedIds.has(r.linkId)).map((r) => ({ ...r, thumbnailUrl: fresh.find((l) => l.id === r.linkId)?.thumbnailUrl ?? r.thumbnailUrl }));
      const res = await prefetchImages(subset);
      if (res.imageErrors.length === 0) {
        setImageErrors([]);
        toast.success('Đã có đủ ảnh — bấm Xuất đối soát');
      } else setImageErrors(res.imageErrors);
    } finally {
      setBusy(false);
    }
  };
  const hrefOf = (id: string) => {
    const r = filtered.find((x) => x.linkId === id);
    return r ? sourceHref(r, newsletters, clips) : null;
  };

  return (
    <div className="space-y-4" data-testid="month-tab">
      <div className="flex flex-wrap items-end gap-3">
        <Select label="Thành viên" value={member} onChange={(e) => setMember(e.target.value)} placeholder="Tất cả" options={members.map((m) => ({ value: m, label: m }))} />
        <Select label="Hạng mục" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Tất cả" options={categories.map((c) => ({ value: c, label: c }))} />
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={perMember} onChange={(e) => setPerMember(e.target.checked)} /> Mỗi thành viên 1 sheet
        </label>
        <Button onClick={onExport} disabled={busy || filtered.length === 0} icon={<Download className="h-4 w-4" />}>
          Xuất đối soát
        </Button>
      </div>

      {imageErrors.length > 0 && (
        <ImageErrorsDialog
          errors={imageErrors}
          busy={busy}
          hrefOf={hrefOf}
          onPaste={saveManualThumb}
          onRetry={() => void onRetry()}
          onExportWithout={() => void runExport(true)}
          onClose={() => setImageErrors([])}
        />
      )}

      {filtered.length === 0 ? (
        <EmptyState title="Không có sản phẩm" />
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Thành viên</TH>
                {matrix.cats.map((c) => (
                  <TH key={c}>{c}</TH>
                ))}
                <TH>Tổng thời lượng video</TH>
              </TR>
            </THead>
            <TBody>
              {matrix.people.map((p) => (
                <TR key={p}>
                  <TD>{p}</TD>
                  {matrix.cats.map((c) => (
                    <TD key={c}>{matrix.cell(p, c)}</TD>
                  ))}
                  <TD>{formatTotal(matrix.dur(p))}</TD>
                </TR>
              ))}
              <TR>
                <TD>Tổng</TD>
                {matrix.cats.map((c) => (
                  <TD key={c}>{filtered.filter((r) => r.categoryName === c).length}</TD>
                ))}
                <TD>{formatTotal(totalDur)}</TD>
              </TR>
            </TBody>
          </Table>
        </Card>
      )}

      <Card>
        <CardHeader title={`Thiếu thông tin (${incomplete.length})`} />
        {incomplete.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-fg-muted">Không có sản phẩm nào thiếu thông tin.</p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Tiêu đề</TH>
                <TH>Người làm</TH>
                <TH>Thiếu</TH>
              </TR>
            </THead>
            <TBody>
              {incomplete.map((r) => (
                <TR key={r.linkId}>
                  <TD>{r.title}</TD>
                  <TD>{r.staffName || NONE}</TD>
                  <TD>
                    {r.missing.map((m) => MISSING_LABEL[m]).join(', ')}
                    {r.missing.includes('image') && <PasteImageButton onImage={(f) => saveManualThumb(r.linkId, f)} />}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
