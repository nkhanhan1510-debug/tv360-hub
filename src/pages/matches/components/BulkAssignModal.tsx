import { useMemo, useState } from 'react';
import { useAuth } from '@/auth';
import { ConflictBadge } from '@/components/shared';
import { Button, Modal, Select, Table, TBody, TD, TH, THead, TR, Textarea, useToast } from '@/components/ui';
import { db, useCollection } from '@/data';
import { formatVN } from '@/lib/time';
import { AdBrandList } from '@/features/ads';
import type { AdBrand, Assignment, ID, Match } from '@/types';
import { assignStaff, checkFor, mainRoleId } from '../lib/ops';
import { MatchTitle } from '@/features/teamLogos';

/** Assign one staff member to many matches, previewing conflicts (incl. conflicts among the selected matches). */
export function BulkAssignModal({ open, onClose, matches, onDone }: { open: boolean; onClose: () => void; matches: Match[]; onDone?: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const staff = useCollection('staff');
  const roles = useCollection('assignmentRoles');
  useCollection('assignments');
  const [staffId, setStaffId] = useState('');
  const [roleId, setRoleId] = useState('');
  const [status, setStatus] = useState<'published' | 'draft'>('published');
  const [reason, setReason] = useState('');

  const sorted = useMemo(() => [...matches].sort((a, b) => a.startAt.localeCompare(b.startAt)), [matches]);

  // simulate sequential assignment so conflicts between selected matches show up
  const preview = useMemo(() => {
    if (!staffId) return [];
    const extra: Assignment[] = [];
    const now = new Date().toISOString();
    return sorted.map((m) => {
      const r = checkFor(m, staffId, undefined, extra);
      if (r && r.level !== 'blocked')
        extra.push({ id: `sim-${m.id}`, matchId: m.id, staffId, roleId: '', status: 'draft', hasConflict: false, createdAt: now, updatedAt: now });
      return { m, r };
    });
  }, [sorted, staffId]);

  const errors = preview.filter((p) => p.r?.level === 'error').length;
  const blocked = preview.filter((p) => p.r?.level === 'blocked').length;
  const needReason = errors > 0;

  const submit = () => {
    if (!staffId) return;
    if (needReason && !can('override')) return toast.error('Có xung đột — chỉ Manager/Admin được ghi đè');
    if (needReason && !reason.trim()) return toast.error('Nhập lý do ghi đè cho các trận xung đột');
    let ok = 0;
    let fail = 0;
    let conflicts = 0;
    for (const { m } of preview) {
      const out = assignStaff(m, staffId, { roleId: roleId || mainRoleId(), status, overrideReason: reason, canOverride: can('override') });
      if (out.ok) {
        ok++;
        if (out.assignment?.hasConflict) conflicts++;
      } else fail++;
    }
    toast[fail ? 'warning' : 'success'](`Đã phân công ${ok} trận cho ${db.get('staff', staffId)?.displayName}`, [fail ? `${fail} trận bị chặn` : '', conflicts ? `${conflicts} ghi đè xung đột` : ''].filter(Boolean).join(' · '));
    setReason('');
    onDone?.();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Phân công hàng loạt (${matches.length} trận)`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={submit} disabled={!staffId || blocked === preview.length}>
            Phân công
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select
          label="Người phụ trách"
          value={staffId}
          onChange={(e) => setStaffId(e.target.value)}
          placeholder="— Chọn —"
          options={staff.filter((s) => s.status === 'active' && s.systemRole !== 'viewer').map((s) => ({ value: s.id, label: s.displayName }))}
        />
        <Select
          label="Vai trò"
          value={roleId}
          onChange={(e) => setRoleId(e.target.value)}
          placeholder="Trực chính (mặc định)"
          options={roles.filter((r) => r.isActive).sort((a, b) => a.sortOrder - b.sortOrder).map((r) => ({ value: r.id, label: r.name }))}
        />
        <Select
          label="Trạng thái"
          value={status}
          onChange={(e) => setStatus(e.target.value as 'published' | 'draft')}
          options={[
            { value: 'published', label: 'Công bố ngay' },
            { value: 'draft', label: 'Bản nháp' },
          ]}
        />
      </div>
      {staffId && (
        <>
          <Table wrapperClassName="mt-4 max-h-72 overflow-y-auto">
            <THead>
              <TR>
                <TH>Thời gian</TH>
                <TH>Trận</TH>
                <TH>Kiểm tra</TH>
              </TR>
            </THead>
            <TBody>
              {preview.map(({ m, r }) => (
                <TR key={m.id}>
                  <TD className="whitespace-nowrap tabular-nums">{formatVN(m.startAt, 'dd/MM HH:mm')}</TD>
                  <TD>
                    <MatchTitle match={m} size="xs" />
                  </TD>
                  <TD>
                    {r && <ConflictBadge level={r.level} issues={r.issues} />}
                    {r && r.level !== 'ok' && <div className="mt-0.5 text-[11px] text-fg-muted">{r.issues.map((i) => i.message).join('; ')}</div>}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {blocked > 0 && <p className="mt-2 text-xs text-danger">{blocked} trận bị chặn (đã được phân công) sẽ bị bỏ qua.</p>}
          {needReason && (
            <Textarea
              wrapperClassName="mt-3"
              label={`Lý do ghi đè (${errors} trận xung đột)`}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              hint={can('override') ? undefined : 'Bạn không có quyền ghi đè xung đột'}
            />
          )}
        </>
      )}
    </Modal>
  );
}

/** Simple picker modal for bulk channel / status change. */
export function BulkPickModal({
  open,
  onClose,
  title,
  options,
  multi,
  onSubmit,
  extra,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  options: { value: ID; label: string }[];
  multi?: boolean;
  onSubmit: (values: ID[], mode: 'replace' | 'add') => void;
  extra?: string;
}) {
  const [values, setValues] = useState<ID[]>([]);
  const [mode, setMode] = useState<'replace' | 'add'>('replace');
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      description={extra}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button
            disabled={!values.length}
            onClick={() => {
              onSubmit(values, mode);
              setValues([]);
              onClose();
            }}
          >
            Áp dụng
          </Button>
        </>
      }
    >
      {multi ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {options.map((o) => {
              const on = values.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setValues((v) => (on ? v.filter((x) => x !== o.value) : [...v, o.value]))}
                  className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-primary bg-primary-soft text-primary' : 'border-border text-fg-muted'}`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          <Select
            label="Cách áp dụng"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'replace' | 'add')}
            options={[
              { value: 'replace', label: 'Thay thế kênh hiện có' },
              { value: 'add', label: 'Thêm vào kênh hiện có' },
            ]}
          />
        </div>
      ) : (
        <Select value={values[0] ?? ''} onChange={(e) => setValues(e.target.value ? [e.target.value] : [])} placeholder="— Chọn —" options={options} />
      )}
    </Modal>
  );
}

/** Bulk ad-brand assignment: add / replace / remove brands on the selected matches. */
export function BulkAdsModal({
  open,
  onClose,
  count,
  brands,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  count: number;
  brands: AdBrand[];
  onSubmit: (ids: ID[], mode: 'add' | 'replace' | 'remove') => void;
}) {
  const [values, setValues] = useState<ID[]>([]);
  const [mode, setMode] = useState<'add' | 'replace' | 'remove'>('add');
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={`Gán quảng cáo (${count} trận)`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button
            disabled={mode !== 'replace' && !values.length}
            onClick={() => {
              onSubmit(values, mode);
              setValues([]);
              onClose();
            }}
          >
            Áp dụng
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <AdBrandList brands={brands} value={values} onChange={setValues} className="rounded-lg border border-border p-2" />
        <Select
          label="Cách áp dụng"
          value={mode}
          onChange={(e) => setMode(e.target.value as 'add' | 'replace' | 'remove')}
          options={[
            { value: 'add', label: 'Thêm vào' },
            { value: 'replace', label: 'Thay thế' },
            { value: 'remove', label: 'Bỏ' },
          ]}
        />
      </div>
    </Modal>
  );
}
