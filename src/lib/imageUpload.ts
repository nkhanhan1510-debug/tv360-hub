import { isSupabaseMode, supabase } from '@/data/supabaseClient';

export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const IMAGE_MAX_DIMENSION = 256;
export const BRAND_BUCKET = 'brand-assets';
export const LINK_THUMB_BUCKET = 'link-thumbs';

const EXT_BY_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Returns a Vietnamese error message, or null when the file is acceptable. */
export function validateImageFile(file: File): string | null {
  if (!EXT_BY_TYPE[file.type]) return 'Định dạng ảnh không hợp lệ. Chỉ hỗ trợ PNG, JPG hoặc WEBP.';
  if (file.size <= 0) return 'Tệp ảnh trống.';
  if (file.size > IMAGE_MAX_BYTES) return 'Ảnh quá lớn. Dung lượng tối đa là 2 MB.';
  return null;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không đọc được ảnh. Vui lòng thử tệp khác.'));
    };
    img.src = objectUrl;
  });
}

/** Downscale to max 256px (keeps aspect ratio). Output keeps transparency for PNG; others become WEBP. */
async function resizeToCanvas(file: File): Promise<{ canvas: HTMLCanvasElement; outType: string }> {
  const img = await loadImage(file);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, IMAGE_MAX_DIMENSION / Math.max(w, h, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, outType: file.type === 'image/png' ? 'image/png' : 'image/webp' };
}

const toBlob = (canvas: HTMLCanvasElement, type: string): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh. Vui lòng thử tệp khác.'))), type, 0.85),
  );

/** Encode and report the type the browser really produced (toBlob may silently fall back to PNG for webp). */
export async function encodeCanvas(canvas: HTMLCanvasElement, wanted: string): Promise<{ blob: Blob; type: string; ext: string }> {
  const blob = await toBlob(canvas, wanted);
  const type = EXT_BY_TYPE[blob.type] ? blob.type : 'image/png';
  return { blob, type, ext: EXT_BY_TYPE[type] };
}

/**
 * Upload an image and return a URL usable in <img src>. The image is always resized to max 256px first.
 * Supabase mode -> Storage bucket `brand-assets` at `{folder}/{id}-{timestamp}.{ext}` (public URL).
 * Local mode -> resized data URL (stored in IndexedDB with the entity).
 */
export async function uploadImage(file: File, folder: string, id = 'img', bucket: string = BRAND_BUCKET): Promise<string> {
  const invalid = validateImageFile(file);
  if (invalid) throw new Error(invalid);

  const { canvas, outType } = await resizeToCanvas(file);
  if (isSupabaseMode && supabase) {
    const { blob, type, ext } = await encodeCanvas(canvas, outType);
    const path = `${folder}/${id}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: type, upsert: false });
    if (error) throw new Error(`Tải ảnh lên thất bại: ${error.message}`);
    return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }
  return canvas.toDataURL(outType, 0.85);
}
