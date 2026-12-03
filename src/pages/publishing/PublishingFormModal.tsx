import { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, Input, Modal, Select, Textarea, useConfirm, useToast } from '@/components/ui';
import { db, useCollection } from '@/data';
import { formatVN, nowISO } from '@/lib/time';
import type { ID, PublishingRecord, PublishingStatus } from '@/types';
import { PUBLISHING_STATUS_LABEL } from '@/types';
import { MatchPicker } from '@/pages/tasks/components/MatchPicker';
import { inputToIso, isoToInput, useOwnPerms } from '@/pages/tasks/utils';

export const PUBLISHING_STATUS_ORDER: PublishingStatus[] = ['unscheduled', 'scheduled', 'published', 'error', 'removed', 'cancelled'];

interface FormState {
  matchId: ID | null;
  taskId: ID | '';
  title: string;
  contentType: string;
  platformId: ID | '';
  pageName: string;
  ownerId: ID | '';
  scheduled: string;
  published: string;
  status: PublishingStatus;
  postUrl: string;
  note: string;
}

export const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

export function PublishingFormModal({
  open,
  onClose,
  record,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  record: PublishingRecord | null;
  defaults?: Partial<Pick<PublishingRecord, 'platformId' | 'matchId'>>;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const perms = useOwnPerms();
  const platforms = useCollection('socialPlatforms');
  const staff = useCollection('staff');
  const tasks = useCollection('tasks');
  const [f, setF] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const readOnly = !!record && !perms.canEditOwned(record.ownerId);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (record) {
      setF({
        matchId: record.matchId ?? null,
        taskId: record.taskId ?? '',
        title: record.title,
        contentType: record.contentType ?? '',
        platformId: record.platformId ?? '',
        pageName: record.pageName ?? '',
        ownerId: record.ownerId ?? '',
        scheduled: isoToInput(record.scheduledAt),
        published: isoToInput(record.publishedAt),
        status: record.status,
        postUrl: record.postUrl ?? '',
        note: record.note ?? '',
      });
    } else {
      const p = defaults?.platformId ? db.get('socialPlatforms', defaults.platformId) : undefined;
      setF({
        matchId: defaults?.matchId ?? null,
        taskId: '',
        title: '',
        contentType: '',
        platformId: p?.id ?? '',
        pageName: p?.name ?? '',
        ownerId: perms.me ?? '',
        scheduled: '',
        published: '',
        status: 'unscheduled',
        postUrl: '',
        note: '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, record?.id]);

  const taskOptions = useMemo(
    () => tasks.filter((t) => !f?.matchId || t.matchId === f.matchId).map((t) => ({ value: t.id, label: t.title })),
    [tasks, f?.matchId],
  );

  if (!f) return null;
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => (s ? { ...s, [k]: v } : s));

  const onPlatform = (id: string) => {
    const p = platforms.find((x) => x.id === id);
    const prev = platforms.find((x) => x.id === f.platformId);
    setF((s) => (s ? { ...s, platformId: id, pageName: !s.pageName || s.pageName === prev?.name ? (p?.name ?? '') : s.pageName } : s));
  };
  const onTask = (id: string) => {
    const t = tasks.find((x) => x.id === id);
    setF((s) => {
      if (!s) return s;
      const next = { ...s, taskId: id };
      if (t) {
        if (!s.matchId && t.matchId) next.matchId = t.matchId;
        if (!s.title.trim()) next.title = t.title;
        if (!s.contentType.trim() && t.taskTypeId) next.contentType = db.get('taskTypes', t.taskTypeId)?.name ?? '';
      }
      return next;
    });
  };
  const onStatus = (st: PublishingStatus) => {
    setF((s) => {
      if (!s) return s;
      const next = { ...s, status: st };
      if (st === 'published' && !s.published) next.published = isoToInput(nowISO());
      return next;
    });
  };

  const save = () => {
    const errs: Record<string, string> = {};
    if (!f.title.trim()) errs.title = 'Nhập tiêu đề nội dung';
    if (!f.platformId) errs.platformId = 'Chọn nền tảng';
    if (f.postUrl.trim() && !isUrl(f.postUrl)) errs.postUrl = 'URL phải bắt đầu bằng http:// hoặc https://';
    if (f.status === 'published' && !f.postUrl.trim()) errs.postUrl = 'Đã đăng thì cần URL bài đăng';
    if (f.status === 'published' && !f.published) errs.published = 'Nhập giờ đăng thực tế';
    if (f.status === 'scheduled' && !f.scheduled) errs.scheduled = 'Đã lên lịch thì cần giờ đăng dự kiến';
    if (f.scheduled && !inputToIso(f.scheduled)) errs.scheduled = 'Thời gian không hợp lệ';
    if (f.published && !inputToIso(f.published)) errs.published = 'Thời gian không hợp lệ';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const payload = {
      matchId: f.matchId,
      taskId: f.taskId || null,
      title: f.title.trim(),
      contentType: f.contentType.trim(),
      platformId: f.platformId || null,
      pageName: f.pageName.trim(),
      ownerId: perms.isManager ? f.ownerId || null : (record?.ownerId ?? perms.me),
      scheduledAt: inputToIso(f.scheduled),
      publishedAt: inputToIso(f.published),
      status: f.status,
      postUrl: f.postUrl.trim(),
      note: f.note.trim(),
    };
    if (record) {
      db.update('publishingRecords', record.id, payload);
      toast.success('Đã lưu bản ghi xuất bản');
    } else {
      db.insert('publishingRecords', payload);
      toast.success('Đã tạo bản ghi xuất bản');
    }
    onClose();
  };

  const remove = async () => {
    if (!record) return;
    const ok = await confirm({ title: 'Xóa bản ghi?', message: `"${record.title}" sẽ bị xóa.`, danger: true, confirmText: 'Xóa' });
    if (!ok) return;
    db.remove('publishingRecords', record.id);
    toast.success('Đã xóa bản ghi');
    onClose();
  };

  const platformOptions = [...platforms]
    .filter((p) => p.isActive || p.id === f.platformId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((p) => ({ value: p.id, label: p.name + (p.isActive ? '' : ' (ngừng dùng)') }));
  const staffOptions = staff
    .filter((s) => s.status !== 'left' || s.id === f.ownerId)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'))
    .map((s) => ({ value: s.id, label: s.displayName }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={record ? (readOnly ? 'Chi tiết bản ghi xuất bản' : 'Sửa bản ghi xuất bản') : 'Thêm bản ghi xuất bản'}
      description={record ? `Tạo lúc ${formatVN(record.createdAt)} · cập nhật ${formatVN(record.updatedAt)}` : 'Chỉ theo dõi, hệ thống không tự đăng bài.'}
      footer={
        <>
          {record && !readOnly && (
            <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 size={14} />} onClick={remove}>
              Xóa
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {readOnly ? 'Đóng' : 'Hủy'}
          </Button>
          {!readOnly && <Button onClick={save}>{record ? 'Lưu' : 'Tạo'}</Button>}
        </>
      }
    >
      <fieldset disabled={readOnly} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input label="Tiêu đề nội dung *" value={f.title} onChange={(e) => set('title', e.target.value)} error={errors.title} wrapperClassName="sm:col-span-2" />
        <MatchPicker value={f.matchId} onChange={(id) => setF((s) => (s ? { ...s, matchId: id, taskId: '' } : s))} label="Trận" disabled={readOnly} />
        <Select label="Đầu việc liên quan" value={f.taskId} onChange={(e) => onTask(e.target.value)} placeholder="— Không —" options={taskOptions} />
        <Input label="Loại nội dung" value={f.contentType} onChange={(e) => set('contentType', e.target.value)} placeholder="VD: Highlight, Ảnh tỉ số…" />
        <Select label="Nền tảng *" value={f.platformId} onChange={(e) => onPlatform(e.target.value)} placeholder="— Chọn —" options={platformOptions} error={errors.platformId} />
        <Input label="Trang / kênh đăng" value={f.pageName} onChange={(e) => set('pageName', e.target.value)} placeholder="VD: Fanpage TV360 Thể Thao" />
        <Select
          label="Người phụ trách"
          value={f.ownerId}
          onChange={(e) => set('ownerId', e.target.value)}
          placeholder="— Chưa giao —"
          options={staffOptions}
          disabled={!perms.isManager}
        />
        <Input label="Giờ đăng dự kiến" type="datetime-local" value={f.scheduled} onChange={(e) => set('scheduled', e.target.value)} error={errors.scheduled} />
        <Input label="Giờ đăng thực tế" type="datetime-local" value={f.published} onChange={(e) => set('published', e.target.value)} error={errors.published} />
        <Select
          label="Trạng thái"
          value={f.status}
          onChange={(e) => onStatus(e.target.value as PublishingStatus)}
          options={PUBLISHING_STATUS_ORDER.map((s) => ({ value: s, label: PUBLISHING_STATUS_LABEL[s] }))}
        />
        <Input label="URL bài đăng" value={f.postUrl} onChange={(e) => set('postUrl', e.target.value)} placeholder="https://…" error={errors.postUrl} />
        <Textarea label="Ghi chú" value={f.note} onChange={(e) => set('note', e.target.value)} rows={2} wrapperClassName="sm:col-span-2" />
      </fieldset>
    </Modal>
  );
}
