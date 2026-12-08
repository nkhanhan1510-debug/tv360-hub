import { describe, expect, it } from 'vitest';
import type { ProductRow } from '@/features/products';
import { buildDoiSoatWorkbook, prefetchImages, sheetName } from './exportDoiSoat';

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);
const row = (p: Partial<ProductRow>): ProductRow => ({
  linkId: 'l', ownerType: 'match', ownerId: 'm', slot: 's', seq: 1, url: 'https://y/1', title: 't', categoryId: 'c', categoryName: 'B', isVideo: true,
  durationSec: 125, publishedAt: '2026-12-05', staffId: 's1', staffName: 'An', thumbnailUrl: null, missing: [], sourceLabel: '', ...p,
});
const fakeFetch = (async (url: string) => {
  if (String(url).includes('bad')) return { ok: false } as Response;
  return { ok: true, headers: new Headers({ 'content-type': 'image/png' }), arrayBuffer: async () => PNG.buffer } as unknown as Response;
}) as unknown as typeof fetch;

const rows = [
  row({ linkId: '1', categoryName: 'B', publishedAt: '2026-12-09', title: 'b2' }),
  row({ linkId: '2', categoryName: 'A', publishedAt: '2026-12-10', isVideo: false, durationSec: null, title: 'a', thumbnailUrl: 'https://img/ok.png' }),
  row({ linkId: '3', categoryName: 'B', publishedAt: '2026-12-01', title: 'b1', thumbnailUrl: 'https://img/bad.png', staffName: 'Bình' }),
  row({ linkId: '4', categoryName: 'B', publishedAt: '2026-12-02', title: 'b3', thumbnailUrl: 'http://img/insecure.png' }),
];

describe('buildDoiSoatWorkbook', () => {
  it('writes headers, freeze, order, TT, formats, image fallback', async () => {
    const wb = await buildDoiSoatWorkbook({ month: '2026-12', rows, fetchImpl: fakeFetch });
    const ws = wb.getWorksheet('T12')!;
    expect(ws.getRow(1).values).toEqual([undefined, 'TT', 'Hạng mục', 'Tiêu đề', 'Thời lượng', 'Ngày public', 'Link', 'Ảnh sản phẩm', 'Người làm']);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', xSplit: 3, ySplit: 1 });
    expect((ws.getColumn(3).values as unknown[]).slice(2)).toEqual(['a', 'b1', 'b3', 'b2']);
    expect((ws.getColumn(1).values as unknown[]).slice(2)).toEqual([1, 2, 3, 4]);
    expect(ws.getCell('D2').value).toBe('');
    expect(ws.getCell('D3').value).toBe('2:05');
    expect(ws.getCell('E2').value).toBe('10/12/2026');
    expect(ws.getCell('F2').value).toMatchObject({ hyperlink: 'https://y/1' });
    expect(ws.getImages()).toHaveLength(1);
    for (const a of ['G3', 'G4', 'G5']) {
      expect(ws.getCell(a).value ?? '').toBe('');
      expect(String(ws.getCell(a).note)).toContain('Thiếu ảnh');
      expect(ws.getCell(a).fill).toMatchObject({ fgColor: { argb: 'FFFF9999' } });
    }
  });
  it('prefetchImages reports failed and missing images without URL text', async () => {
    const { images, imageErrors } = await prefetchImages(rows, fakeFetch);
    expect([...images.keys()]).toEqual(['2']);
    expect(imageErrors.map((e) => e.linkId).sort()).toEqual(['1', '3', '4']);
    expect(imageErrors.find((e) => e.linkId === '3')).toMatchObject({ title: 'b1', owner: 'Bình', reason: 'Không tải được ảnh' });
  });
  it('creates one sheet per member', async () => {
    const wb = await buildDoiSoatWorkbook({ month: '2026-12', rows, perMember: true, fetchImpl: fakeFetch });
    expect(wb.worksheets.map((w) => w.name).sort()).toEqual(['An', 'Bình']);
  });
  it('sanitizes sheet names', () => {
    const used = new Set<string>();
    expect(sheetName('a/b:c', used)).toBe('a b c');
    expect(sheetName('x'.repeat(40), used)).toHaveLength(31);
    expect(sheetName('a/b:c', used)).toBe('a b c_2');
  });
});
