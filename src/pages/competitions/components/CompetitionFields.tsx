import { useMemo } from 'react';
import { useCollection } from '@/data';
import { Checkbox, Input, Select, Textarea } from '@/components/ui';
import { LICENSE_STATUS_LABEL, type Competition, type ID, type LicenseStatus } from '@/types';
import { HEX_RE, isImageSource, isOversizedDataUrl, isRenderableImage } from '../lib/helpers';
import { CompetitionAvatar } from '@/components/shared/CompetitionAvatar';
import { CompetitionAvatarEditor } from './CompetitionAvatarEditor';

export interface CompDraft {
  name: string;
  shortName: string;
  sportId: ID;
  groupName: string;
  description: string;
  licenseStatus: LicenseStatus;
  isActive: boolean;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  defaultDurationMin: string;
  defaultChannelIds: ID[];
  defaultPlatformIds: ID[];
}

export type CompErrors = Partial<Record<keyof CompDraft, string>>;

export const compDraftFrom = (c?: Competition | null, sportId = ''): CompDraft => ({
  name: c?.name ?? '',
  shortName: c?.shortName ?? '',
  sportId: c?.sportId ?? sportId,
  groupName: c?.groupName ?? '',
  description: c?.description ?? '',
  licenseStatus: c?.licenseStatus ?? 'active',
  isActive: c?.isActive ?? true,
  logoUrl: c?.logoUrl ?? '',
  primaryColor: c?.primaryColor ?? '#E30613',
  secondaryColor: c?.secondaryColor ?? '',
  defaultDurationMin: c?.defaultDurationMin ? String(c.defaultDurationMin) : '',
  defaultChannelIds: c?.defaultChannelIds ?? [],
  defaultPlatformIds: c?.defaultPlatformIds ?? [],
});

export function validateInfo(d: CompDraft, all: Competition[], selfId?: ID): CompErrors {
  const e: CompErrors = {};
  const norm = (s: string) => s.trim().toLowerCase();
  if (!d.name.trim()) e.name = 'Vui lòng nhập tên giải';
  else if (all.some((c) => c.id !== selfId && norm(c.name) === norm(d.name))) e.name = 'Tên giải đã tồn tại';
  if (!d.shortName.trim()) e.shortName = 'Vui lòng nhập tên ngắn';
  else if (d.shortName.trim().length > 12) e.shortName = 'Tối đa 12 ký tự';
  else if (all.some((c) => c.id !== selfId && norm(c.shortName) === norm(d.shortName))) e.shortName = 'Tên ngắn đã được dùng';
  if (!d.sportId) e.sportId = 'Vui lòng chọn môn thể thao';
  return e;
}

/** `savedLogoUrl`: the persisted value; an unchanged legacy (e.g. http://) logo is not re-validated. */
export function validateIdentity(d: CompDraft, savedLogoUrl = ''): CompErrors {
  const e: CompErrors = {};
  if (!HEX_RE.test(d.primaryColor)) e.primaryColor = 'Mã màu dạng #RRGGBB';
  if (d.secondaryColor && !HEX_RE.test(d.secondaryColor)) e.secondaryColor = 'Mã màu dạng #RRGGBB';
  if (d.logoUrl.trim() && d.logoUrl.trim() !== savedLogoUrl.trim()) {
    if (isOversizedDataUrl(d.logoUrl)) e.logoUrl = 'Ảnh dán trực tiếp quá lớn (tối đa ~300 KB). Hãy tải ảnh lên hoặc dùng đường dẫn https://';
    else if (!isImageSource(d.logoUrl)) e.logoUrl = 'Ảnh phải là đường dẫn https:// hợp lệ';
  }
  if (d.defaultDurationMin.trim()) {
    const n = Number(d.defaultDurationMin);
    if (!Number.isInteger(n) || n < 1 || n > 1440) e.defaultDurationMin = 'Nhập số phút từ 1 đến 1440';
  }
  return e;
}

/** Convert draft to competition fields (without sortOrder). */
export const compPayload = (d: CompDraft) => ({
  name: d.name.trim(),
  shortName: d.shortName.trim(),
  sportId: d.sportId,
  groupName: d.groupName.trim(),
  description: d.description.trim(),
  licenseStatus: d.licenseStatus,
  isActive: d.isActive,
  logoUrl: d.logoUrl.trim(),
  primaryColor: d.primaryColor,
  secondaryColor: d.secondaryColor || '',
  defaultDurationMin: d.defaultDurationMin.trim() ? Number(d.defaultDurationMin) : null,
  defaultChannelIds: d.defaultChannelIds,
  defaultPlatformIds: d.defaultPlatformIds,
});

type FieldsProps = { d: CompDraft; errors: CompErrors; set: <K extends keyof CompDraft>(k: K, v: CompDraft[K]) => void };

export function InfoFields({ d, errors, set }: FieldsProps) {
  const sports = useCollection('sports');
  const competitions = useCollection('competitions');
  const groups = useMemo(() => [...new Set(competitions.map((c) => c.groupName).filter(Boolean) as string[])].sort(), [competitions]);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Input label="Tên đầy đủ" required value={d.name} error={errors.name} onChange={(e) => set('name', e.target.value)} placeholder="VD: UEFA Nations League" wrapperClassName="sm:col-span-2" />
      <Input label="Tên ngắn" required value={d.shortName} error={errors.shortName} onChange={(e) => set('shortName', e.target.value)} placeholder="UNL, UCL, F1…" />
      <Select
        label="Môn thể thao"
        required
        value={d.sportId}
        error={errors.sportId}
        placeholder="— Chọn môn —"
        onChange={(e) => set('sportId', e.target.value)}
        options={[...sports]
          .filter((s) => s.isActive || s.id === d.sportId)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((s) => ({ value: s.id, label: `${s.icon ? s.icon + ' ' : ''}${s.name}` }))}
      />
      <div>
        <Input label="Nhóm" value={d.groupName} onChange={(e) => set('groupName', e.target.value)} placeholder="VD: Các giải Cup châu Âu" list="comp-groups" />
        <datalist id="comp-groups">
          {groups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </div>
      <Select
        label="Trạng thái bản quyền"
        value={d.licenseStatus}
        onChange={(e) => set('licenseStatus', e.target.value as LicenseStatus)}
        options={(Object.keys(LICENSE_STATUS_LABEL) as LicenseStatus[]).map((k) => ({ value: k, label: LICENSE_STATUS_LABEL[k] }))}
      />
      <Textarea label="Mô tả" value={d.description} onChange={(e) => set('description', e.target.value)} wrapperClassName="sm:col-span-2" />
      <div className="sm:col-span-2">
        <Checkbox label="Đang hiển thị" description="Bỏ chọn để ẩn giải khỏi các lựa chọn mới." checked={d.isActive} onChange={(e) => set('isActive', e.target.checked)} />
      </div>
    </div>
  );
}

function ColorInput({ label, value, error, onChange, optional }: { label: string; value: string; error?: string; onChange: (v: string) => void; optional?: boolean }) {
  return (
    <div className="flex items-end gap-2">
      <input
        type="color"
        aria-label={label}
        value={HEX_RE.test(value) ? value : '#ffffff'}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-12 shrink-0 cursor-pointer rounded border border-border bg-surface p-0.5"
      />
      <Input label={label} wrapperClassName="flex-1" value={value} error={error} placeholder={optional ? 'Không bắt buộc' : '#RRGGBB'} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function MultiCheck({ label, options, value, onChange }: { label: string; options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-col gap-1 sm:col-span-2">
      <span className="text-xs font-medium">{label}</span>
      <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-md border border-border p-2">
        {options.length ? (
          options.map((o) => (
            <Checkbox key={o.value} label={o.label} checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((x) => x !== o.value))} />
          ))
        ) : (
          <span className="text-xs text-fg-muted">Chưa có lựa chọn — thêm trong Quản trị danh mục</span>
        )}
      </div>
    </div>
  );
}

export function IdentityFields({ d, errors, set }: FieldsProps) {
  const channels = useCollection('broadcastChannels');
  const platforms = useCollection('socialPlatforms');
  const sports = useCollection('sports');
  const sport = sports.find((s) => s.id === d.sportId);
  const opt = <T extends { id: string; name: string; isActive: boolean; sortOrder: number }>(rows: T[], selected: string[]) =>
    [...rows].filter((r) => r.isActive || selected.includes(r.id)).sort((a, b) => a.sortOrder - b.sortOrder).map((r) => ({ value: r.id, label: r.name }));
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="flex items-center gap-3 rounded-lg border border-border p-3 sm:col-span-2" style={{ borderLeft: `4px solid ${HEX_RE.test(d.primaryColor) ? d.primaryColor : '#ccc'}` }}>
        <CompetitionAvatar competition={{ ...d, logoUrl: isRenderableImage(d.logoUrl) ? d.logoUrl : '' }} size="lg" />
        <div>
          <div className="font-semibold">{d.name || 'Tên giải'}</div>
          <div className="text-xs text-fg-muted">Xem trước nhận diện</div>
        </div>
      </div>
      <ColorInput label="Màu chính" value={d.primaryColor} error={errors.primaryColor} onChange={(v) => set('primaryColor', v)} />
      <ColorInput label="Màu phụ" optional value={d.secondaryColor} error={errors.secondaryColor} onChange={(v) => set('secondaryColor', v)} />
      <CompetitionAvatarEditor competition={d} value={d.logoUrl} onChange={(v) => set('logoUrl', v)} error={errors.logoUrl} idHint={d.shortName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || undefined} />
      <Input
        label="Thời lượng trực mặc định (phút)"
        type="number"
        min={1}
        value={d.defaultDurationMin}
        error={errors.defaultDurationMin}
        onChange={(e) => set('defaultDurationMin', e.target.value)}
        placeholder={sport ? `Theo môn: ${sport.defaultDurationMin}` : ''}
        hint="Để trống = dùng thời lượng mặc định của môn"
      />
      <div />
      <MultiCheck label="Kênh phát sóng mặc định" options={opt(channels, d.defaultChannelIds)} value={d.defaultChannelIds} onChange={(v) => set('defaultChannelIds', v)} />
      <MultiCheck label="Nền tảng Social mặc định" options={opt(platforms, d.defaultPlatformIds)} value={d.defaultPlatformIds} onChange={(v) => set('defaultPlatformIds', v)} />
    </div>
  );
}
