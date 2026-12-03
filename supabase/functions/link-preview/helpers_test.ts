import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  buildCorsHeaders,
  capError,
  DEFAULT_DEV_ORIGIN,
  MAX_ERROR_LEN,
  MAX_TITLE_LEN,
  resolveAllowedOrigin,
  sanitizeTitle,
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
