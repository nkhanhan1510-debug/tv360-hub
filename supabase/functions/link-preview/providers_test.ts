import { assertEquals } from 'jsr:@std/assert@1';
import { detectProvider, sniffImage, youtubeId } from './providers.ts';

Deno.test('sniffImage detects jpeg/png/webp and rejects gif/other', () => {
  assertEquals(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.contentType, 'image/jpeg');
  assertEquals(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))?.ext, 'png');
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
  assertEquals(sniffImage(webp)?.contentType, 'image/webp');
  assertEquals(sniffImage(new TextEncoder().encode('GIF89a....')), null);
  assertEquals(sniffImage(new TextEncoder().encode('<svg xmlns=')), null);
  assertEquals(sniffImage(new Uint8Array([0xff, 0xd8])), null);
  assertEquals(sniffImage(new Uint8Array()), null);
});

Deno.test('youtubeId handles common URL forms', () => {
  const id = 'dQw4w9WgXcQ';
  for (
    const u of [
      `https://www.youtube.com/watch?v=${id}&t=10`,
      `https://youtu.be/${id}?si=abc`,
      `https://www.youtube.com/shorts/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `https://m.youtube.com/live/${id}`,
      `https://youtube.com/watch?feature=x&v=${id}`,
    ]
  ) assertEquals(youtubeId(u), id, u);
});

Deno.test('youtubeId rejects non-youtube / malformed', () => {
  assertEquals(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assertEquals(youtubeId('https://www.youtube.com/watch?v=short'), null);
  assertEquals(youtubeId('nonsense'), null);
});

Deno.test('detectProvider', () => {
  assertEquals(detectProvider('youtu.be'), 'youtube');
  assertEquals(detectProvider('vm.tiktok.com'), 'tiktok');
  assertEquals(detectProvider('fb.watch'), 'facebook');
  assertEquals(detectProvider('www.threads.net'), 'instagram');
  assertEquals(detectProvider('example.com'), 'generic');
});

import { graphVersion } from './providers.ts';

Deno.test('graphVersion defaults and validates', () => {
  assertEquals(graphVersion(undefined), 'v21.0');
  assertEquals(graphVersion('v22.0'), 'v22.0');
  assertEquals(graphVersion('../x'), 'v21.0');
});
