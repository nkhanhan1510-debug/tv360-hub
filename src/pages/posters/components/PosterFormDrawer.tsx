import { useEffect, useState } from 'react';
import { Button, Drawer, Field, Input, Select, Textarea, useToast } from '@/components/ui';
import { db, useCollection } from '@/data';
import { POSTER_LINK_SLOTS } from '@/features/posters';
import { LinksPanel } from '@/pages/matches/components/LinksPanel';
import { localDateStr } from '@/lib/time';
import { LINK_THUMB_BUCKET, uploadImage } from '@/lib/imageUpload';
import type { ID, Poster } from '@/types';
import { Thumb } from '../lib';

const SLOT_LABEL: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', threads: 'Threads', other: 'Khác' };
const SLOTS = POSTER_LINK_SLOTS.map((s) => ({ slot: s, label: SLOT_LABEL[s], expected: s === 'other' ? null : s }));

interface Props {
  open: boolean;
  poster: Poster | null;
  currentStaffId: ID;
  onClose: () => void;
}

export function PosterFormDrawer({ open, poster, currentStaffId, onClose }: Props) {
  const toast = useToast();
  const types = useCollection('posterTypes').filter((t) => t.active);
  const competitions = useCollection('competitions');
  const staff = useCollection('staff');
  const [title, setTitle] = useState('');
  const [typeId, setTypeId] = useState('');
  const [competitionId, setCompetitionId] = useState('');
  const [designerId, setDesignerId] = useState('');
  const [publishDate, setPublishDate] = useState('');
  const [note, setNote] = useState('');
  const [thumb, setThumb] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<ID | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(poster?.title ?? '');
    setTypeId(poster?.typeId ?? '');
    setCompetitionId(poster?.competitionId ?? '');
    setDesignerId(poster?.designerId ?? currentStaffId);
    setPublishDate(poster?.publishDate ?? localDateStr(new Date()));
    setNote(poster?.note ?? '');
    setThumb(poster?.thumbnailUrl ?? null);
    setError(null);
    setSavedId(poster?.id ?? null);
  }, [open, poster, currentStaffId]);

  const fields = () => ({
    typeId,
    title: title.trim(),
    competitionId: competitionId || null,
    designerId: designerId || null,
    publishDate,
    note: note.trim() || null,
    thumbnailUrl: thumb,
  });

  const validate = (): boolean => {
    const msg = !title.trim() ? 'Nhập tiêu đề' : !typeId ? 'Chọn loại poster' : !publishDate ? 'Chọn ngày đăng' : null;
    setError(msg);
    return !msg;
  };

  const persist = (): ID | null => {
    if (!validate()) return null;
    if (savedId) {
      db.update('posters', savedId, fields());
      return savedId;
    }
    return db.insert('posters', { ...fields(), createdBy: currentStaffId }).id;
  };

  const save = () => {
    if (persist()) onClose();
  };

  // Links need an owner id: persist the poster first, then show the LinksPanel.
  const saveForLinks = () => {
    const id = persist();
    if (id) setSavedId(id);
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    try {
      setThumb(await uploadImage(file, 'manual/posters', savedId ?? 'new', LINK_THUMB_BUCKET));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tải ảnh thất bại');
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={poster ? 'Sửa poster' : 'Thêm poster'}
      widthClass="w-full sm:max-w-lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          <Button onClick={save}>Lưu</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input label="Tiêu đề" required value={title} onChange={(e) => setTitle(e.target.value)} />
        <Select label="Loại poster" required value={typeId} onChange={(e) => setTypeId(e.target.value)} placeholder="Chọn loại" options={types.map((t) => ({ value: t.id, label: t.name }))} />
        <Select label="Giải đấu" value={competitionId} onChange={(e) => setCompetitionId(e.target.value)} placeholder="Không gắn giải" options={competitions.map((c) => ({ value: c.id, label: c.name }))} />
        <Select
          label="Designer"
          value={designerId}
          onChange={(e) => setDesignerId(e.target.value)}
          placeholder="Chưa chọn"
          options={staff.filter((s) => s.status === 'active' || s.id === designerId).map((s) => ({ value: s.id, label: s.displayName }))}
        />
        <Input label="Ngày đăng" type="date" required value={publishDate} onChange={(e) => setPublishDate(e.target.value)} />
        <Textarea label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
        <Field label="Ảnh thumbnail">
          <div className="flex items-center gap-3">
            <div className="h-16 w-24 shrink-0 overflow-hidden rounded border border-border">
              <Thumb url={thumb} />
            </div>
            <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Tải ảnh thumbnail" onChange={(e) => void onFile(e.target.files?.[0])} />
            {thumb && (
              <Button size="xs" variant="ghost" onClick={() => setThumb(null)}>
                Xóa ảnh
              </Button>
            )}
          </div>
        </Field>
        {error && <p className="text-xs text-danger">{error}</p>}
        {savedId ? (
          <LinksPanel ownerType="poster" ownerId={savedId} slots={SLOTS} title="Link đăng" />
        ) : (
          <Button variant="outline" onClick={saveForLinks}>
            Lưu để thêm link đăng
          </Button>
        )}
      </div>
    </Drawer>
  );
}
