import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  buildCorsHeaders,
  capError,
  DEFAULT_DEV_ORIGIN,
  MAX_ERROR_LEN,
  MAX_TITLE_LEN,
  resolveAllowedOrigin,
  mergeAutoFields,
  parseIsoDuration,
  sanitizeTitle,
  tiktokIdFromUrl,
  tiktokPublishedVN,
  vnDateFromIso,
} from './helpers.ts';

Deno.test('sanitizeTitle strips control chars, collapses whitespace, caps length', () => {
  assertEquals(sanitizeTitle('  Hello  \n\t World‮  '), 'Hello World');
  assertEquals(sanitizeTitle('   '), null);
  assertEquals(sanitizeTitle(null), null);
  assertEquals(sanitizeTitle('a'.repeat(1000))?.length, MAX_TITLE_LEN);
});

Deno.test('capError caps to 200 chars', () => {
  assertEquals(capError('x'.repeat(500)).length, MAX_ERROR_LEN);
});

Deno.test('resolveAllowedOrigin: unset/invalid -> dev default, valid -> origin', () => {
  assertEquals(resolveAllowedOrigin(undefined), DEFAULT_DEV_ORIGIN);
  assertEquals(resolveAllowedOrigin('https://app.example.com/path'), 'https://app.example.com');
  let logged = false;
  assertEquals(resolveAllowedOrigin('not a url', () => (logged = true)), DEFAULT_DEV_ORIGIN);
  assert(logged);
});

Deno.test('buildCorsHeaders omits allow-origin for foreign origins', () => {
  const ok = buildCorsHeaders('https://a.com', 'https://a.com');
  assertEquals(ok['access-control-allow-origin'], 'https://a.com');
  const bad = buildCorsHeaders('https://a.com', 'https://evil.com');
  assertEquals('access-control-allow-origin' in bad, false);
  assertEquals('access-control-allow-origin' in buildCorsHeaders('https://a.com', null), false);
});

Deno.test('sanitizeTitle truncates by code points', () => {
  const out = sanitizeTitle(String.fromCodePoint(0x1f600).repeat(400));
  assertEquals(Array.from(out ?? '').length, 300);
});

Deno.test('parseIsoDuration', () => {
  assertEquals(parseIsoDuration('PT1H2M3S'), 3723);
  assertEquals(parseIsoDuration('PT45S'), 45);
  assertEquals(parseIsoDuration('P1DT1H'), 90000);
  assertEquals(parseIsoDuration('PT10M'), 600);
  assertEquals(parseIsoDuration('P0D'), 0);
  assertEquals(parseIsoDuration('P'), null);
  assertEquals(parseIsoDuration('PT'), null);
  assertEquals(parseIsoDuration('abc'), null);
  assertEquals(parseIsoDuration(null), null);
});

Deno.test('vnDateFromIso uses UTC+7', () => {
  assertEquals(vnDateFromIso('2026-03-01T18:00:00Z'), '2026-03-02');
  assertEquals(vnDateFromIso('2026-03-01T16:59:59Z'), '2026-03-01');
  assertEquals(vnDateFromIso('bad'), null);
});

Deno.test('tiktok id + published date', () => {
  assertEquals(tiktokIdFromUrl('https://www.tiktok.com/@a/video/7234567890123456789?x=1'), '7234567890123456789');
  assertEquals(tiktokIdFromUrl('https://vm.tiktok.com/abc/'), null);
  // 1700000000 s = 2023-11-14T22:13:20Z = 2023-11-15 VN
  const id = (BigInt(1700000000) << 32n).toString();
  assertEquals(tiktokPublishedVN(id), '2023-11-15');
  assertEquals(tiktokPublishedVN('123456789012'), null); // implies 1970s -> rejected
  assertEquals(tiktokPublishedVN(null), null);
});

Deno.test('mergeAutoFields respects user-set values', () => {
  const r = mergeAutoFields(
    { title: 'User title', published_at: null, duration_sec: 30, thumbnail_url: null, auto_fields: ['duration_sec'] },
    { title: 'Auto', published_at: '2026-01-01', duration_sec: 99, thumbnail_url: 'u' },
  );
  assertEquals(r.patch, { published_at: '2026-01-01', duration_sec: 99, thumbnail_url: 'u' });
  assertEquals(r.autoFields.sort(), ['duration_sec', 'published_at', 'thumbnail_url']);
  const r2 = mergeAutoFields({ title: 'x', auto_fields: ['title', 'title'] }, { title: null });
  assertEquals(r2.patch, {});
  assertEquals(r2.autoFields, ['title']);
});
