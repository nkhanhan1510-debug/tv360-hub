import { useState } from 'react';
import { TASKS_ENABLED } from '@/lib/features';
import { Check, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useCollection } from '@/data';
import { Button, Checkbox, Input, Modal, Select, Textarea, useToast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { LINK_KIND_LABEL, type Competition, type CompetitionLinkKind, type ID } from '@/types';
import { type CompDraft, type CompErrors, IdentityFields, InfoFields, compDraftFrom, compPayload, firstInvalid, validateIdentity, validateInfo } from './CompetitionFields';
import { createCompetition, defaultSeasonDraft, isDriveUrl, isUrl, type LinkDraft } from '../lib/helpers';

const STEPS = ['Thông tin', 'Nhận diện', 'Link tài nguyên & mẫu đầu việc'];
const KIND_OPTIONS = (Object.keys(LINK_KIND_LABEL) as CompetitionLinkKind[]).map((k) => ({ value: k, label: LINK_KIND_LABEL[k] }));

export function CompetitionWizard({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Competition) => void }) {
  const competitions = useCollection('competitions');
  const sports = useCollection('sports');
  const taskTypes = useCollection('taskTypes');
  const toast = useToast();

  const [step, setStep] = useState(0);
  const [d, setD] = useState<CompDraft>(() => compDraftFrom(null, sports.find((s) => s.isActive)?.id ?? ''));
  const [errors, setErrors] = useState<CompErrors>({});
  const set = <K extends keyof CompDraft>(k: K, v: CompDraft[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const [season, setSeason] = useState(() => defaultSeasonDraft());
  const [seasonErr, setSeasonErr] = useState('');
  const [links, setLinks] = useState<LinkDraft[]>([]);
  const [tplIds, setTplIds] = useState<ID[]>(() => taskTypes.filter((t) => t.isActive).slice(0, 4).map((t) => t.id));
  const [saving, setSaving] = useState(false);

  const next = () => {
    if (step === 0) {
      const e = validateInfo(d, competitions);
      setErrors(e);
      if (Object.keys(e).length) {
        toast.error(`Vui lòng kiểm tra lại: ${firstInvalid(e)?.label ?? ''}`);
        return;
      }
    }
    if (step === 1) {
      const e = validateIdentity(d);
      setErrors(e);
      if (Object.keys(e).length) {
        toast.error(`Vui lòng kiểm tra lại: ${firstInvalid(e)?.label ?? ''}`);
        return;
      }
    }
    setStep((s) => Math.min(2, s + 1));
  };

  const submit = () => {
    if (!season.name.trim()) return setSeasonErr('Vui lòng nhập tên mùa giải');
    if (!season.startDate || !season.endDate) return setSeasonErr('Vui lòng chọn ngày bắt đầu và kết thúc');
    if (season.endDate < season.startDate) return setSeasonErr('Ngày kết thúc phải sau ngày bắt đầu');
    const bad = links.find((l) => (l.title.trim() || l.url.trim()) && (!l.title.trim() || !isUrl(l.url)));
    if (bad) {
      toast.error('Link tài nguyên không hợp lệ', 'Mỗi link cần tiêu đề và URL bắt đầu bằng http:// hoặc https://');
      return;
    }
    setSaving(true);
    try {
      const sortOrder = competitions.reduce((m, c) => Math.max(m, c.sortOrder + 1), 0);
      const c = createCompetition({ ...compPayload(d), sortOrder } as unknown as Parameters<typeof createCompetition>[0], { name: season.name.trim(), startDate: season.startDate, endDate: season.endDate }, links, TASKS_ENABLED ? tplIds : []);
      onCreated(c);
    } catch (err) {
      toast.error('Không tạo được giải đấu', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title="Thêm giải đấu"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          {step > 0 && (
            <Button variant="outline" onClick={() => setStep((s) => s - 1)}>
              Quay lại
            </Button>
          )}
          {step < 2 ? <Button onClick={next}>Tiếp tục</Button> : <Button loading={saving} onClick={submit}>Tạo giải đấu</Button>}
        </>
      }
    >
      <ol className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold',
                i === step ? 'bg-primary text-primary-fg' : i < step ? 'bg-success text-white' : 'bg-bg-muted text-fg-muted',
              )}
            >
              {i < step ? <Check size={13} /> : i + 1}
            </span>
            <span className={cn(i === step ? 'font-medium text-fg' : 'text-fg-muted')}>{s}</span>
            {i < STEPS.length - 1 && <span className="mx-1 text-fg-muted">›</span>}
          </li>
        ))}
      </ol>

      {step === 0 && <InfoFields d={d} errors={errors} set={set} />}
      {step === 1 && <IdentityFields d={d} errors={errors} set={set} />}
      {step === 2 && (
        <div className="flex flex-col gap-5">
          <section>
            <h4 className="mb-2 text-sm font-semibold">Mùa giải hiện tại</h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input label="Tên mùa giải" required value={season.name} onChange={(e) => (setSeason({ ...season, name: e.target.value }), setSeasonErr(''))} placeholder="2026/27" />
              <Input label="Bắt đầu" type="date" value={season.startDate} onChange={(e) => (setSeason({ ...season, startDate: e.target.value }), setSeasonErr(''))} />
              <Input label="Kết thúc" type="date" value={season.endDate} onChange={(e) => (setSeason({ ...season, endDate: e.target.value }), setSeasonErr(''))} />
            </div>
            {seasonErr && <p className="mt-1 text-xs text-danger">{seasonErr}</p>}
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-sm font-semibold">Link tài nguyên (Drive)</h4>
              <Button size="xs" variant="outline" icon={<Plus size={14} />} onClick={() => setLinks([...links, { title: '', kind: 'brand_assets', url: '', note: '' }])}>
                Thêm link
              </Button>
            </div>
            <p className="mb-2 text-xs text-fg-muted">Quyền truy cập phụ thuộc vào cài đặt chia sẻ trên Google Drive. Có thể bỏ trống và thêm sau.</p>
            <div className="flex flex-col gap-3">
              {links.map((l, i) => (
                <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_180px_auto]">
                  <Input label="Tiêu đề" value={l.title} onChange={(e) => setLinks(links.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))} placeholder="VD: Brand Assets UNL" />
                  <Select label="Loại" value={l.kind} options={KIND_OPTIONS} onChange={(e) => setLinks(links.map((x, k) => (k === i ? { ...x, kind: e.target.value as CompetitionLinkKind } : x)))} />
                  <div className="flex items-end">
                    <Button size="sm" variant="ghost" aria-label="Xóa link" onClick={() => setLinks(links.filter((_, k) => k !== i))}>
                      <Trash2 size={15} />
                    </Button>
                  </div>
                  <Input
                    label="URL"
                    type="url"
                    wrapperClassName="sm:col-span-3"
                    value={l.url}
                    onChange={(e) => setLinks(links.map((x, k) => (k === i ? { ...x, url: e.target.value } : x)))}
                    placeholder="https://drive.google.com/…"
                    error={l.url.trim() && !isUrl(l.url) ? 'URL không hợp lệ' : undefined}
                  />
                  {isUrl(l.url) && !isDriveUrl(l.url) && (
                    <p className="flex items-center gap-1 text-xs text-warning sm:col-span-3">
                      <TriangleAlert size={13} /> Không phải link Google Drive/Docs — vẫn có thể lưu.
                    </p>
                  )}
                  <Textarea label="Ghi chú" rows={2} wrapperClassName="sm:col-span-3" value={l.note ?? ''} onChange={(e) => setLinks(links.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} />
                </div>
              ))}
              {!links.length && <p className="text-xs text-fg-muted">Chưa có link nào.</p>}
            </div>
          </section>

          {TASKS_ENABLED && (
          <section>
            <h4 className="mb-2 text-sm font-semibold">Mẫu đầu việc mặc định</h4>
            <p className="mb-2 text-xs text-fg-muted">Các loại đầu việc sẽ được gợi ý khi tạo trận của giải này.</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-md border border-border p-2">
              {taskTypes.filter((t) => t.isActive).length ? (
                [...taskTypes]
                  .filter((t) => t.isActive)
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((t) => (
                    <Checkbox
                      key={t.id}
                      label={t.name}
                      checked={tplIds.includes(t.id)}
                      onChange={(e) => setTplIds(e.target.checked ? [...tplIds, t.id] : tplIds.filter((x) => x !== t.id))}
                    />
                  ))
              ) : (
                <span className="text-xs text-fg-muted">Chưa có loại đầu việc — thêm trong Quản trị danh mục</span>
              )}
            </div>
          </section>
          )}
        </div>
      )}
    </Modal>
  );
}
