import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '@/auth';
import { Button } from '@/components/ui/Button';
import { formatVN } from '@/lib/time';
import { readSyncConfig } from './syncConfig';
import { useSyncStatus } from './syncStatus';

/** Manual sync + last-run summary. Renders nothing unless admin/manager and VITE_SCHEDULE_SHEET_ID is set. */
export function SyncNowButton() {
  const { isManager } = useAuth();
  const s = useSyncStatus();
  const [open, setOpen] = useState(false);
  if (!isManager || !readSyncConfig().sheetId) return null;
  const r = s.result;
  return (
    <div className="relative flex flex-wrap items-center gap-2 text-xs text-fg-muted">
      <Button size="sm" variant="outline" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={s.running} onClick={() => void import('./runSync').then((m) => m.runScheduleSync({ force: true }))}>
        Đồng bộ
      </Button>
      {s.lastRunAt && <span>Lần cuối: {formatVN(s.lastRunAt, 'dd/MM HH:mm')}</span>}
      {r && (
        <span>
          {r.created} mới · {r.updated} cập nhật · {r.missing} mất · {r.restored} khôi phục
        </span>
      )}
      {s.error && <span role="alert" className="text-danger">Lỗi: {s.error}</span>}
      {s.inferredCount > 0 && <span>{s.inferredCount} trận suy ngày</span>}
      {(s.skipped.length > 0 || (s.tabs?.skipped.length ?? 0) > 0) && (
        <button type="button" className="text-warning underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {s.skipped.length} dòng không đọc được{s.tabs && s.tabs.skipped.length > 0 ? ` · ${s.tabs.skipped.length} tab bỏ qua` : ''}
        </button>
      )}
      {open && (
        <div role="dialog" aria-label="Dòng không đọc được" className="absolute right-0 top-full z-30 mt-1 max-h-64 w-80 overflow-y-auto rounded-md border border-border bg-surface p-2 text-fg shadow-lg">
          {s.tabs && s.tabs.skipped.length > 0 && (
            <ul aria-label="Tab bỏ qua" className="mb-2 space-y-0.5 border-b border-border pb-2">
              {s.tabs.skipped.map((t) => (
                <li key={t.title}>
                  <b>{t.title}</b>: {t.reason}
                </li>
              ))}
            </ul>
          )}
          <ul className="space-y-1">
            {s.skipped.map((k) => (
              <li key={`${k.sheet}:${k.sheetRow}`}>
                <b>
                  {k.sheet} · dòng {k.sheetRow}
                </b>
                : {k.reason}
                <div className="truncate text-fg-muted">{k.raw.filter(Boolean).join(' | ')}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
