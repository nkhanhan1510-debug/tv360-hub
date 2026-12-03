import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { db } from '@/data';
import { Badge, Button, Input, Modal, Select, Textarea, useConfirm, useToast } from '@/components/ui';
import { formatVN, fromLocalInput, localDateStr, localTimeStr } from '@/lib/time';
import { BUSY_KIND_LABEL, type BusyKind, type BusySlot, type ID } from '@/types';
import {
  createBusySlots,
  parseRecurrence,
  recurrenceRuleFor,
  removeBusySlots,
  updateBusySlot,
  weeklyOccurrences,
} from '@/pages/board/assignmentActions';

export interface BusyDraft {
  staffId: ID;
  startAt: string;
  endAt: string;
}

const KIND_OPTIONS = (Object.keys(BUSY_KIND_LABEL) as BusyKind[]).map((k) => ({ value: k, label: BUSY_KIND_LABEL[k] }));

/** Create (draft) or edit (slot) a busy slot. */
export function BusyEditModal({
  slot,
  draft,
  readOnly,
  onClose,
}: {
  slot?: BusySlot | null;
  draft?: BusyDraft | null;
  readOnly?: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const open = !!slot || !!draft;
  const src = slot ?? draft;
  const [sd, setSd] = useState('');
  const [st, setSt] = useState('');
  const [ed, setEd] = useState('');
  const [et, setEt] = useState('');
  const [kind, setKind] = useState<BusyKind>('personal');
  const [reason, setReason] = useState('');
  const [weeks, setWeeks] = useState(1);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!src) return;
    setSd(localDateStr(src.startAt));
    setSt(localTimeStr(src.startAt));
    setEd(localDateStr(src.endAt));
    setEt(localTimeStr(src.endAt));
    setKind(slot?.kind ?? 'personal');
    setReason(slot?.reason ?? '');
    setWeeks(1);
    setErr(null);
  }, [src, slot]);

  if (!open || !src) return null;
  const staffName = db.get('staff', src.staffId)?.displayName ?? '';
  const rec = parseRecurrence(slot?.recurrenceRule);
  const series = rec ? db.list('busySlots').filter((b) => b.staffId === slot!.staffId && parseRecurrence(b.recurrenceRule)?.uid === rec.uid) : [];

  const report = (r: { conflicts: number; late: number }, msg: string) => {
    if (r.conflicts) toast.warning(msg, `${r.conflicts} ca trực bị trùng lịch bận — đã báo Manager`);
    else if (r.late) toast.warning(msg, 'Đăng ký sau hạn chốt — đánh dấu "Đăng ký muộn"');
    else toast.success(msg);
  };

  const save = () => {
    if (!sd || !st || !ed || !et) return setErr('Nhập đủ thời gian bắt đầu và kết thúc');
    const startAt = fromLocalInput(sd, st);
    const endAt = fromLocalInput(ed, et);
    if (new Date(endAt) <= new Date(startAt)) return setErr('Thời gian kết thúc phải sau thời gian bắt đầu (chọn ngày hôm sau nếu qua đêm)');
    if (new Date(endAt).getTime() - new Date(startAt).getTime() > 31 * 86_400_000) return setErr('Một khung bận tối đa 31 ngày');
    if (slot) {
      report(updateBusySlot(slot.id, { startAt, endAt, kind, reason: reason.trim() }), 'Đã cập nhật lịch bận');
    } else {
      const n = Math.min(52, Math.max(1, weeks));
      const uid = n > 1 ? crypto.randomUUID?.() ?? String(Date.now()) : '';
      const rows = weeklyOccurrences(startAt, endAt, n).map((o) => ({
        staffId: src.staffId,
        ...o,
        kind,
        reason: reason.trim(),
        recurrenceRule: n > 1 ? recurrenceRuleFor(n, uid) : null,
      }));
      report(createBusySlots(rows), n > 1 ? `Đã thêm ${n} khung bận lặp hằng tuần` : 'Đã thêm lịch bận');
    }
    onClose();
  };

  const del = async (all: boolean) => {
    const ids = all ? series.filter((b) => b.startAt >= slot!.startAt).map((b) => b.id) : [slot!.id];
    const ok = await confirm({ title: 'Xóa lịch bận?', message: all ? `Xóa ${ids.length} khung (từ khung này trở đi) của chuỗi lặp.` : 'Xóa khung bận này.', danger: true, confirmText: 'Xóa' });
    if (!ok) return;
    removeBusySlots(ids);
    toast.success('Đã xóa lịch bận');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={slot ? 'Sửa lịch bận' : 'Thêm lịch bận'}
      description={staffName}
      footer={
        readOnly ? (
          <Button variant="ghost" onClick={onClose}>
            Đóng
          </Button>
        ) : (
          <>
            {slot && (
              <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 size={15} />} onClick={() => del(false)}>
                Xóa
              </Button>
            )}
            {slot && series.length > 1 && (
              <Button variant="ghost" className="text-danger" onClick={() => del(true)}>
                Xóa cả chuỗi lặp
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              Hủy
            </Button>
            <Button onClick={save}>Lưu</Button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Input label="Ngày bắt đầu" type="date" value={sd} onChange={(e) => setSd(e.target.value)} />
          <Input label="Giờ bắt đầu" type="time" value={st} onChange={(e) => setSt(e.target.value)} />
          <Input label="Ngày kết thúc" type="date" value={ed} onChange={(e) => setEd(e.target.value)} hint="Chọn ngày hôm sau nếu bận qua đêm" />
          <Input label="Giờ kết thúc" type="time" value={et} onChange={(e) => setEt(e.target.value)} />
        </div>
        <Select label="Loại" value={kind} options={KIND_OPTIONS} onChange={(e) => setKind(e.target.value as BusyKind)} />
        <Textarea label="Lý do (tùy chọn)" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        {!slot && (
          <Input
            label="Lặp lại hằng tuần (số tuần)"
            type="number"
            min={1}
            max={52}
            value={weeks}
            onChange={(e) => setWeeks(Number(e.target.value) || 1)}
            hint={weeks > 1 ? `Tạo ${weeks} khung, mỗi ${formatVN(fromLocalInput(sd || localDateStr(new Date()), st || '00:00'), 'EEEE')} trong ${weeks} tuần` : '1 = không lặp'}
          />
        )}
        {slot && (
          <div className="flex flex-wrap gap-2 text-xs">
            {slot.isLate && <Badge variant="warning">Đăng ký muộn</Badge>}
            {rec && <Badge variant="info">Lặp hằng tuần · {rec.count} tuần</Badge>}
            <span className="text-fg-muted">Tạo lúc {formatVN(slot.createdAt)}</span>
          </div>
        )}
        {err && <p className="text-sm text-danger">{err}</p>}
      </fieldset>
    </Modal>
  );
}
