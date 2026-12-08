import { useRef, useState, type ClipboardEvent } from 'react';
import { ClipboardPaste, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { validateImageFile } from '@/lib/imageUpload';

export const NO_IMAGE_IN_CLIPBOARD = 'Clipboard không có ảnh — hãy chụp/copy ảnh rồi bấm lại';
const ACCEPT = 'image/png,image/jpeg,image/webp';

export interface PasteImageButtonProps {
  onImage: (file: File) => Promise<void>;
  disabled?: boolean;
  label?: string;
}

/** Paste an image from the clipboard (button click or Ctrl+V while focused), with a file-picker fallback. */
export function PasteImageButton({ onImage, disabled, label = 'Dán ảnh' }: PasteImageButtonProps) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const deliver = async (file: File) => {
    const invalid = validateImageFile(file);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    setBusy(true);
    try {
      await onImage(file);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Không tải được ảnh');
    } finally {
      setBusy(false);
    }
  };

  const readClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((t) => /^image\/(png|jpeg|webp)$/.test(t));
        if (type) {
          const blob = await item.getType(type);
          await deliver(new File([blob], `paste.${type.split('/')[1]}`, { type }));
          return;
        }
      }
    } catch {
      /* permission denied or unsupported: same hint as "no image" */
    }
    toast.error(NO_IMAGE_IN_CLIPBOARD);
  };

  const onPaste = (e: ClipboardEvent) => {
    const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    void deliver(file);
  };

  const off = disabled || busy;
  return (
    <span className="inline-flex items-center gap-1">
      <Button variant="ghost" size="xs" type="button" disabled={off} onClick={() => void readClipboard()} onPaste={onPaste}>
        <ClipboardPaste size={12} /> {label}
      </Button>
      <Button variant="ghost" size="xs" type="button" disabled={off} aria-label="Chọn ảnh từ máy" onClick={() => fileRef.current?.click()}>
        <FolderOpen size={12} />
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        hidden
        data-testid="paste-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void deliver(f);
        }}
      />
    </span>
  );
}
