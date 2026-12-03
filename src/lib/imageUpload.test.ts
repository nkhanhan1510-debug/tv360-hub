// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const upload = vi.fn();
const getPublicUrl = vi.fn();
let supabaseMode = false;

vi.mock('@/data/supabaseClient', () => ({
  get isSupabaseMode() {
    return supabaseMode;
  },
  get supabase() {
    return supabaseMode ? { storage: { from: () => ({ upload, getPublicUrl }) } } : null;
  },
}));

import { IMAGE_MAX_BYTES, uploadImage, validateImageFile } from './imageUpload';

const file = (name: string, type: string, size = 100) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

describe('validateImageFile', () => {
  it('accepts png/jpg/webp within 2MB', () => {
    for (const [n, t] of [['a.png', 'image/png'], ['a.jpg', 'image/jpeg'], ['a.webp', 'image/webp']])
      expect(validateImageFile(file(n, t))).toBeNull();
  });
  it('rejects unsupported type with Vietnamese message', () => {
    expect(validateImageFile(file('a.gif', 'image/gif'))).toMatch(/PNG|JPG|WEBP/);
    expect(validateImageFile(file('a.svg', 'image/svg+xml'))).toMatch(/PNG/);
    expect(validateImageFile(file('a.pdf', 'application/pdf'))).not.toBeNull();
  });
  it('rejects files over 2MB', () => {
    expect(validateImageFile(file('a.png', 'image/png', IMAGE_MAX_BYTES + 1))).toMatch(/2 MB/);
  });
  it('rejects empty file', () => {
    expect(validateImageFile(file('a.png', 'image/png', 0))).not.toBeNull();
  });
});

describe('uploadImage', () => {
  beforeEach(() => {
    upload.mockReset();
    getPublicUrl.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    supabaseMode = false;
  });

  it('throws on invalid file before touching anything', async () => {
    await expect(uploadImage(file('a.gif', 'image/gif'), 'competitions')).rejects.toThrow(/PNG/);
  });

  it('local mode: resizes via canvas to max 256px and returns a data URL', async () => {
    const drawImage = vi.fn();
    let canvasSize = { w: 0, h: 0 };
    vi.stubGlobal(
      'Image',
      class {
        width = 1024;
        height = 512;
        naturalWidth = 1024;
        naturalHeight = 512;
        onload: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const orig = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag !== 'canvas') return orig(tag);
      const c = {
        set width(v: number) {
          canvasSize.w = v;
        },
        set height(v: number) {
          canvasSize.h = v;
        },
        getContext: () => ({ drawImage }),
        toDataURL: () => 'data:image/png;base64,AAA',
      };
      return c as unknown as HTMLCanvasElement;
    });
    const url = await uploadImage(file('a.png', 'image/png'), 'competitions');
    expect(url).toBe('data:image/png;base64,AAA');
    expect(canvasSize).toEqual({ w: 256, h: 128 });
    expect(drawImage).toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  const stubImageAndCanvas = (blobType: { v: string }) => {
    vi.stubGlobal(
      'Image',
      class {
        width = 1024;
        height = 512;
        naturalWidth = 1024;
        naturalHeight = 512;
        onload: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const orig = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag !== 'canvas') return orig(tag);
      return {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: vi.fn() }),
        toBlob: (cb: (b: Blob) => void, type: string) => {
          blobType.v = type;
          cb(new Blob(['y'], { type }));
        },
      } as unknown as HTMLCanvasElement;
    });
  };

  it('supabase mode: uploads resized blob to brand-assets and returns public URL', async () => {
    supabaseMode = true;
    const blobType = { v: '' };
    stubImageAndCanvas(blobType);
    upload.mockResolvedValue({ error: null });
    getPublicUrl.mockReturnValue({ data: { publicUrl: 'https://cdn/x.png' } });
    const url = await uploadImage(file('Logo.PNG', 'image/png'), 'competitions', 'abc');
    expect(url).toBe('https://cdn/x.png');
    const path = upload.mock.calls[0][0] as string;
    expect(path).toMatch(/^competitions\/abc-\d+\.png$/);
    expect(upload.mock.calls[0][1]).toBeInstanceOf(Blob);
    expect(blobType.v).toBe('image/png');
    vi.restoreAllMocks();
  });

  it('supabase mode: jpeg input is uploaded as webp', async () => {
    supabaseMode = true;
    stubImageAndCanvas({ v: '' });
    upload.mockResolvedValue({ error: null });
    getPublicUrl.mockReturnValue({ data: { publicUrl: 'https://cdn/x.webp' } });
    await uploadImage(file('a.jpg', 'image/jpeg'), 'competitions', 'abc');
    expect(upload.mock.calls[0][0]).toMatch(/\.webp$/);
    vi.restoreAllMocks();
  });

  it('supabase mode: webp fallback to png is named and typed as png', async () => {
    supabaseMode = true;
    stubImageAndCanvas({ v: '' });
    const spy = document.createElement as unknown as { mockImplementation: (f: (t: string) => unknown) => void };
    const orig = (document as unknown as { createElement: (t: string) => unknown }).createElement;
    void orig;
    spy.mockImplementation((tag: string) => ({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob: (cb: (b: Blob) => void) => cb(new Blob(['y'], { type: 'image/png' })),
      tag,
    }));
    upload.mockResolvedValue({ error: null });
    getPublicUrl.mockReturnValue({ data: { publicUrl: 'https://cdn/x.png' } });
    await uploadImage(file('a.jpg', 'image/jpeg'), 'competitions', 'abc');
    expect(upload.mock.calls[0][0]).toMatch(/\.png$/);
    expect(upload.mock.calls[0][2]).toMatchObject({ contentType: 'image/png' });
    vi.restoreAllMocks();
  });

  it('supabase mode: webp upload has matching contentType', async () => {
    supabaseMode = true;
    stubImageAndCanvas({ v: '' });
    upload.mockResolvedValue({ error: null });
    getPublicUrl.mockReturnValue({ data: { publicUrl: 'https://cdn/x.webp' } });
    await uploadImage(file('a.jpg', 'image/jpeg'), 'competitions', 'abc');
    expect(upload.mock.calls[0][2]).toMatchObject({ contentType: 'image/webp' });
    vi.restoreAllMocks();
  });

  it('supabase mode: surfaces upload errors in Vietnamese', async () => {
    supabaseMode = true;
    stubImageAndCanvas({ v: '' });
    upload.mockResolvedValue({ error: { message: 'boom' } });
    await expect(uploadImage(file('a.png', 'image/png'), 'competitions', 'abc')).rejects.toThrow(/Tải ảnh lên thất bại/);
    vi.restoreAllMocks();
  });
});
