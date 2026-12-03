import { useState } from 'react';
import { db, useCollection } from '@/data';
import { useAuth } from '@/auth';
import { StaffAvatar } from '@/components/shared';
import { Button, Checkbox, Input, Modal, Select } from '@/components/ui';
import { STAFF_STATUS_LABEL, SYSTEM_ROLE_LABEL, type Staff, type StaffStatus, type SystemRole } from '@/types';
import { EMAIL_RE, isUrl, uniqueKey } from '../lib/usage';

const PALETTE = ['#E30613', '#2563EB', '#16A34A', '#F59E0B', '#7C3AED', '#0891B2', '#DB2777', '#4B5563'];

type Draft = Omit<Staff, 'id' | 'createdAt' | 'updatedAt' | 'maxMatchesPerWeek'> & { maxMatchesPerWeek: string };

const empty = (): Draft => ({
  authUserId: null,
  fullName: '',
  displayName: '',
  email: '',
  phone: '',
  avatarUrl: '',
  color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
  systemRole: 'producer',
  maxMatchesPerWeek: '8',
  status: 'active',
  preferredCompetitionIds: [],
});

export function StaffForm({
  staff,
  all,
  onClose,
  onSaved,
}: {
  staff: Staff | null;
  all: Staff[];
  onClose: () => void;
  onSaved: (name: string, isNew: boolean) => void;
}) {
  const { currentStaff } = useAuth();
  const competitions = useCollection('competitions');
  const [d, setD] = useState<Draft>(() => (staff ? { ...staff, maxMatchesPerWeek: String(staff.maxMatchesPerWeek) } : empty()));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const isSelf = !!staff && staff.id === currentStaff?.id;

  const validate = () => {
    const e: Partial<Record<keyof Draft, string>> = {};
    if (!d.fullName.trim()) e.fullName = 'Vui lòng nhập họ tên';
    if (!d.displayName.trim()) e.displayName = 'Vui lòng nhập tên hiển thị';
    else if (all.some((s) => s.id !== staff?.id && uniqueKey(s.displayName) === uniqueKey(d.displayName)))
      e.displayName = 'Tên hiển thị đã được dùng bởi thành viên khác';
    if (d.email?.trim()) {
      if (!EMAIL_RE.test(d.email.trim())) e.email = 'Email không hợp lệ';
      else if (all.some((s) => s.id !== staff?.id && s.email?.trim().toLowerCase() === d.email!.trim().toLowerCase())) e.email = 'Email đã tồn tại';
    }
    if (d.phone?.trim() && !/^[+\d][\d\s.-]{7,15}$/.test(d.phone.trim())) e.phone = 'Số điện thoại không hợp lệ';
    if (d.avatarUrl?.trim() && !isUrl(d.avatarUrl)) e.avatarUrl = 'URL không hợp lệ';
    if (!/^#[0-9a-fA-F]{6}$/.test(d.color)) e.color = 'Mã màu dạng #RRGGBB';
    const n = Number(d.maxMatchesPerWeek);
    if (!Number.isInteger(n) || n < 0 || n > 50) e.maxMatchesPerWeek = 'Nhập số nguyên từ 0 đến 50';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = () => {
    if (!validate()) return;
    const payload = {
      authUserId: d.authUserId ?? null,
      fullName: d.fullName.trim(),
      displayName: d.displayName.trim(),
      email: d.email?.trim() || '',
      phone: d.phone?.trim() || '',
      avatarUrl: d.avatarUrl?.trim() || '',
      color: d.color,
      systemRole: d.systemRole,
      maxMatchesPerWeek: Number(d.maxMatchesPerWeek),
      status: d.status,
      preferredCompetitionIds: d.preferredCompetitionIds,
    };
    if (staff) db.update('staff', staff.id, payload);
    else db.insert('staff', payload);
    onSaved(payload.displayName, !staff);
  };

  const preview: Staff = { ...(staff ?? ({} as Staff)), ...d, avatarUrl: isUrl(d.avatarUrl ?? '') ? d.avatarUrl : '', maxMatchesPerWeek: 0 };
  const compList = [...competitions].filter((c) => c.isActive || d.preferredCompetitionIds.includes(c.id)).sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={staff ? `Sửa thành viên: ${staff.displayName}` : 'Thêm thành viên'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save}>{staff ? 'Lưu thay đổi' : 'Thêm mới'}</Button>
        </>
      }
    >
      <form
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="flex items-center gap-3 sm:col-span-2">
          <StaffAvatar staff={preview} size="lg" />
          <div className="text-sm text-fg-muted">Ảnh đại diện hoặc chữ viết tắt trên nền màu đại diện.</div>
        </div>
        <Input label="Họ và tên" required value={d.fullName} error={errors.fullName} onChange={(e) => set('fullName', e.target.value)} placeholder="VD: Phạm Trung Anh" />
        <Input
          label="Tên hiển thị ngắn"
          required
          value={d.displayName}
          error={errors.displayName}
          hint="Duy nhất — dùng trong lịch và khi import cột Phụ trách"
          onChange={(e) => set('displayName', e.target.value)}
          placeholder="VD: Trung Anh"
        />
        <Input label="Email" type="email" value={d.email ?? ''} error={errors.email} onChange={(e) => set('email', e.target.value)} />
        <Input label="Số điện thoại" value={d.phone ?? ''} error={errors.phone} onChange={(e) => set('phone', e.target.value)} />
        <Input
          label="Avatar (URL)"
          type="url"
          wrapperClassName="sm:col-span-2"
          value={d.avatarUrl ?? ''}
          error={errors.avatarUrl}
          onChange={(e) => set('avatarUrl', e.target.value)}
          placeholder="https://…"
        />
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium">Màu đại diện</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() => set('color', c)}
                className="h-6 w-6 rounded-full border-2"
                style={{ backgroundColor: c, borderColor: d.color.toLowerCase() === c.toLowerCase() ? 'rgb(var(--fg))' : 'transparent' }}
              />
            ))}
            <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : '#000000'} onChange={(e) => set('color', e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-border bg-surface p-0.5" aria-label="Chọn màu khác" />
          </div>
          {errors.color && <p className="text-xs text-danger">{errors.color}</p>}
        </div>
        <Input
          label="Số trận tối đa / tuần"
          type="number"
          min={0}
          max={50}
          value={d.maxMatchesPerWeek}
          error={errors.maxMatchesPerWeek}
          onChange={(e) => set('maxMatchesPerWeek', e.target.value)}
        />
        <Select
          label="Vai trò hệ thống"
          value={d.systemRole}
          disabled={isSelf}
          hint={isSelf ? 'Không thể tự đổi vai trò của chính mình' : undefined}
          onChange={(e) => set('systemRole', e.target.value as SystemRole)}
          options={(Object.keys(SYSTEM_ROLE_LABEL) as SystemRole[]).map((r) => ({ value: r, label: SYSTEM_ROLE_LABEL[r] }))}
        />
        <Select
          label="Trạng thái"
          value={d.status}
          disabled={isSelf}
          onChange={(e) => set('status', e.target.value as StaffStatus)}
          options={(Object.keys(STAFF_STATUS_LABEL) as StaffStatus[]).map((r) => ({ value: r, label: STAFF_STATUS_LABEL[r] }))}
        />
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-xs font-medium">Giải thường phụ trách</span>
          <div className="flex max-h-40 flex-wrap gap-x-4 gap-y-2 overflow-y-auto rounded-md border border-border p-2">
            {compList.length ? (
              compList.map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.name}
                  checked={d.preferredCompetitionIds.includes(c.id)}
                  onChange={(e) =>
                    set('preferredCompetitionIds', e.target.checked ? [...d.preferredCompetitionIds, c.id] : d.preferredCompetitionIds.filter((x) => x !== c.id))
                  }
                />
              ))
            ) : (
              <span className="text-xs text-fg-muted">Chưa có giải đấu</span>
            )}
          </div>
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
