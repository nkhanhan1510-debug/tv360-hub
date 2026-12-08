import { useEffect, useState } from 'react';
import { Button, Input, Modal } from '@/components/ui';
import { db } from '@/data';
import { isSafeTvcUrl } from '@/features/ads';
import type { AdBrand } from '@/types';

/** Small dialog to set the https TVC link of a brand (manager/admin). */
export function AdLinkModal({ brand, onClose }: { brand: AdBrand | null; onClose: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => setUrl(brand?.tvcUrl ?? ''), [brand]);
  const valid = isSafeTvcUrl(url);
  const save = () => {
    if (!brand || !valid) return;
    db.update('adBrands', brand.id, { tvcUrl: url.trim() });
    onClose();
  };
  return (
    <Modal
      open={!!brand}
      onClose={onClose}
      size="sm"
      title={`Thêm link TVC${brand ? ` – ${brand.name}` : ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button disabled={!valid} onClick={save}>
            Lưu
          </Button>
        </>
      }
    >
      <Input label="Link TVC (https://…)" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
      {url && !valid && <p className="mt-1 text-xs text-danger">Chỉ chấp nhận link bắt đầu bằng https://</p>}
    </Modal>
  );
}
