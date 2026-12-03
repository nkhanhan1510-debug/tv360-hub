import { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { CompetitionAvatar } from '@/components/shared/CompetitionAvatar';
import { uploadImage, validateImageFile } from '@/lib/imageUpload';
import type { Competition } from '@/types';
import { isHttpsUrl, isRenderableImage } from '../lib/helpers';

type Props = {
  competition: Pick<Competition, 'name' | 'shortName' | 'primaryColor'> & { secondaryColor?: string };
  value: string;
  onChange: (url: string) => void;
  /** Used in the storage object name. */
  idHint?: string;
  error?: string;
};

/** Upload (png/jpg/webp, <= 2MB) or paste URL, with live preview and remove. */
export function CompetitionAvatarEditor({ competition, value, onChange, idHint, error }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const isData = value.startsWith('data:');
  const requestId = useRef(0);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const invalid = validateImageFile(file);
    if (invalid) return setUploadError(invalid);
    setUploadError('');
    const myId = ++requestId.current;
    setBusy(true);
    try {
      const url = await uploadImage(file, 'competitions', idHint);
      if (myId === requestId.current) onChange(url);
    } catch (e) {
      if (myId === requestId.current) setUploadError(e instanceof Error ? e.message : 'Tải ảnh lên thất bại.');
    } finally {
      if (myId === requestId.current) setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <span className="text-xs font-medium">Ảnh đại diện giải đấu</span>
      <div className="flex flex-wrap items-start gap-3">
        <CompetitionAvatar competition={{ ...competition, logoUrl: isRenderableImage(value) ? value : '' }} size="xl" />
        <div className="flex min-w-[220px] flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-label="Chọn tệp ảnh"
              disabled={busy}
              data-testid="avatar-file"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <Button type="button" variant="secondary" size="sm" icon={<ImagePlus size={14} />} loading={busy} disabled={busy} onClick={() => fileRef.current?.click()}>
              Tải ảnh lên
            </Button>
            {value && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<Trash2 size={14} />}
                disabled={busy}
                onClick={() => {
                  requestId.current++;
                  setUploadError('');
                  onChange('');
                }}
              >
                Xóa ảnh
              </Button>
            )}
          </div>
          <Input
            aria-label="Ảnh (URL)"
            value={isData ? '' : value}
            disabled={busy}
            placeholder={isData ? 'Đã tải ảnh từ máy' : 'Hoặc dán đường dẫn ảnh https://…'}
            onChange={(e) => {
              const v = e.target.value;
              setUploadError(v.trim() && !isHttpsUrl(v) ? 'Chỉ chấp nhận đường dẫn ảnh https://' : '');
              onChange(v);
            }}
            error={uploadError || error}
            hint="PNG, JPG, WEBP — tối đa 2 MB. Ảnh được cắt vuông ở giữa khi hiển thị."
          />
        </div>
      </div>
    </div>
  );
}
