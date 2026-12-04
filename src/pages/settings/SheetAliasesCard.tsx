import { useEffect, useState } from 'react';
import { db, useCollection, useSettings } from '@/data';
import { useAuth } from '@/auth';
import { Button, Card, CardBody, CardFooter, CardHeader, Select, useToast } from '@/components/ui';
import type { ID } from '@/types';

/** "Ghép tên giải từ Google Sheet": maps normalized sheet competition names to competitions. */
export function SheetAliasesCard() {
  const { isManager } = useAuth();
  const toast = useToast();
  const settings = useSettings();
  const competitions = useCollection('competitions');
  const sync = settings.scheduleSync;
  const seen = sync?.lastSeenCompetitionNames ?? [];
  const saved: Record<string, ID> = sync?.competitionAliases ?? {};
  const [draft, setDraft] = useState<Record<string, ID>>(saved);
  useEffect(() => setDraft(saved), [JSON.stringify(saved)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isManager) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const options = [...competitions].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: c.name }));

  const set = (key: string, id: string) =>
    setDraft((d) => {
      const { [key]: _drop, ...rest } = d;
      return id ? { ...rest, [key]: id } : rest;
    });

  const save = () => {
    const base = sync ?? { lastRunAt: null, lastRunBy: null, lastResult: null };
    db.updateSettings({ scheduleSync: { ...base, competitionAliases: draft } });
    toast.success('Đã lưu ghép tên giải');
  };

  return (
    <Card>
      <CardHeader title="Ghép tên giải từ Google Sheet" description="Tên chỉ khác hoa/thường, dấu, khoảng trắng, dấu câu được tự gộp. Chọn giải để ghép các tên khác nhau vào cùng một giải." />
      <CardBody className="space-y-2">
        {seen.length === 0 ? (
          <p className="text-sm text-fg-muted">Chưa có dữ liệu. Bấm “Xem trước” hoặc “Đồng bộ ngay” để lấy danh sách tên giải từ Sheet.</p>
        ) : (
          <div className="divide-y divide-border rounded-md border border-border text-sm">
            {seen.map((s) => (
              <div key={s.key} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_260px]">
                <div>
                  <div className="font-medium">{s.name}</div>
                  <div className="text-xs text-fg-muted">{s.count} dòng</div>
                </div>
                <Select aria-label={`Giải cho ${s.name}`} value={draft[s.key] ?? ''} onChange={(e) => set(s.key, e.target.value)} options={options} placeholder="Tự tạo giải mới" />
              </div>
            ))}
          </div>
        )}
      </CardBody>
      <CardFooter>
        <Button onClick={save} disabled={!dirty}>
          Lưu
        </Button>
      </CardFooter>
    </Card>
  );
}
