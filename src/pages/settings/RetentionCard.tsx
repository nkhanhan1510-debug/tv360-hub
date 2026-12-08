import { useEffect, useState } from 'react';
import { Download, Save } from 'lucide-react';
import { db, useSettings } from '@/data';
import { useAuth } from '@/auth';
import { Button, Card, CardBody, CardFooter, CardHeader, Input, useToast } from '@/components/ui';
import { downloadText } from '@/lib/csv';
import { monthToPurge, nextPurgeDate, retentionCutoff } from '@/lib/retention';
import { buildRetentionBackup, RETENTION_BACKUP_COLLECTIONS, retentionBackupFileName, type RetentionState } from './lib/retentionBackup';

export const clampMonths = (n: number) => Math.min(24, Math.max(1, Math.round(n) || 3));
const dmy = (s: string) => s.split('-').reverse().join('/');

/** "Lưu trữ dữ liệu": retention window (admin edits), next purge date, JSON backup of the month about to be deleted. */
export function RetentionCard() {
  const { isAdmin, isManager } = useAuth();
  const toast = useToast();
  const settings = useSettings();
  const saved = settings.retentionMonths ?? 3;
  const [months, setMonths] = useState(String(saved));
  useEffect(() => setMonths(String(saved)), [saved]);

  if (!isAdmin && !isManager) return null;
  const n = clampMonths(Number(months));
  const now = new Date();
  const nextPurge = nextPurgeDate(now);
  // Data actually deleted on the next purge date (cutoff as of that day), not today's cutoff.
  const purgeDay = new Date(`${nextPurge}T00:00:00+07:00`);
  const cutoff = retentionCutoff(purgeDay, n);
  const purge = monthToPurge(purgeDay, n + 1); // month just before the cutoff

  const save = () => {
    if (!isAdmin) return;
    db.updateSettings({ retentionMonths: n });
    setMonths(String(n));
    toast.success('Đã lưu số tháng giữ lại');
  };
  const exportBackup = () => {
    const state = Object.fromEntries(RETENTION_BACKUP_COLLECTIONS.map((c) => [c, db.list(c)])) as unknown as RetentionState;
    const out = buildRetentionBackup(state, purge, cutoff);
    downloadText(JSON.stringify(out, null, 2), retentionBackupFileName(purge), 'application/json;charset=utf-8');
    toast.success('Đã xuất sao lưu');
  };

  return (
    <Card>
      <CardHeader title="Lưu trữ dữ liệu" description="Máy chủ tự xoá dữ liệu cũ (pg_cron) và gửi nhắc vào ngày 25 hằng tháng." />
      <CardBody className="space-y-3 text-sm">
        <div>
          <Input label="Số tháng giữ lại" type="number" min={1} max={24} value={months} disabled={!isAdmin} onChange={(e) => setMonths(e.target.value)} />
          <p className="mt-1 text-xs text-fg-muted">Giữ tháng hiện tại và {n - 1} tháng trước (1–24). Chỉ admin được đổi.</p>
        </div>
        <p>Ngày xoá kế tiếp: <b>{dmy(nextPurge)} 00:30</b></p>
        <p>Dữ liệu sẽ bị xoá: tháng <b>{purge.month}/{purge.year}</b> và cũ hơn (trước {dmy(cutoff)})</p>
        <p className="text-xs text-fg-muted">Sao lưu chỉ gồm dữ liệu đang tải trong ứng dụng (không gồm nhật ký hoạt động).</p>
      </CardBody>
      <CardFooter>
        <Button variant="secondary" icon={<Download size={15} />} onClick={exportBackup}>Xuất sao lưu JSON tháng sắp xoá</Button>
        {isAdmin && <Button icon={<Save size={15} />} onClick={save} disabled={n === saved}>Lưu</Button>}
      </CardFooter>
    </Card>
  );
}
