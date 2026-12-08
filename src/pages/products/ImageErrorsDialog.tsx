import { ExternalLink } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { PasteImageButton } from '@/components/shared';
import type { ImageError } from './exportDoiSoat';

interface Props {
  errors: readonly ImageError[];
  busy: boolean;
  hrefOf: (linkId: string) => string | null;
  onPaste: (linkId: string, file: File) => Promise<void>;
  onRetry: () => void;
  onExportWithout: () => void;
  onClose: () => void;
}

export function ImageErrorsDialog({ errors, busy, hrefOf, onPaste, onRetry, onExportWithout, onClose }: Props) {
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${errors.length} sản phẩm không lấy được ảnh`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Đóng</Button>
          <Button variant="secondary" onClick={onRetry} disabled={busy}>Thử lại</Button>
          <Button onClick={onExportWithout} disabled={busy}>Xuất không có ảnh các dòng lỗi</Button>
        </>
      }
    >
      <ul className="space-y-2" data-testid="image-errors">
        {errors.map((e) => {
          const href = hrefOf(e.linkId);
          return (
            <li key={e.linkId} className="flex items-center justify-between gap-2 border-b border-border pb-2 text-sm">
              <div className="min-w-0">
                <div className="truncate font-medium">{e.title}</div>
                <div className="text-xs text-fg-muted">{e.owner} · {e.reason}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <PasteImageButton onImage={(f) => onPaste(e.linkId, f)} disabled={busy} />
                {href && (
                  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary">
                    <ExternalLink size={12} /> Mở
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
