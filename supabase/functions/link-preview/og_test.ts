import { assertEquals } from 'jsr:@std/assert@1';
import { parseOg } from './og.ts';

Deno.test('parses og:image and og:title, resolves relative urls', () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="Tom &amp; Jerry">
    <meta content='/img/a.jpg?x=1&amp;y=2' property='og:image'></head></html>`;
  const r = parseOg(html, 'https://example.com/post/1');
  assertEquals(r.image, 'https://example.com/img/a.jpg?x=1&y=2');
  assertEquals(r.title, 'Tom & Jerry');
});

Deno.test('falls back to twitter:image and <title>', () => {
  const html = `<title> Hello </title><meta name="twitter:image" content="https://cdn.x.com/t.png">`;
  const r = parseOg(html, 'https://x.com');
  assertEquals(r.image, 'https://cdn.x.com/t.png');
  assertEquals(r.title, 'Hello');
});

Deno.test('returns nulls when nothing present', () => {
  assertEquals(parseOg('<html></html>', 'https://x.com'), { image: null, title: null });
});

import { decodeEntities, extractTitleTag } from './og.ts';

Deno.test('extractTitleTag handles attrs, case and missing close', () => {
  assertEquals(extractTitleTag('<TITLE lang="x">Hi</TITLE>'), 'Hi');
  assertEquals(extractTitleTag('<titlefoo>x</titlefoo><title>Real</title>'), 'Real');
  assertEquals(extractTitleTag('<title>never closed'), null);
  assertEquals(extractTitleTag('<p>none</p>'), null);
});

Deno.test('decodeEntities drops invalid code points', () => {
  assertEquals(decodeEntities('a&#1114112;b&#xD800;c&#x41;'), 'abcA');
});
