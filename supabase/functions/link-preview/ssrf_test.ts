import { assert, assertEquals } from 'jsr:@std/assert@1';
import { IMAGE_CDN_HOSTS, isAllowedHost, isBlockedIp, parseDohAnswers } from './ssrf.ts';

Deno.test('blocks Teredo, NAT64, 6to4, reserved IPv4 ranges', () => {
  for (
    const ip of [
      '2001:0:4136:e378:8000:63bf:3fff:fdd2',
      '64:ff9b::7f00:1',
      '64:ff9b::10.0.0.1',
      '64:ff9b:1::1',
      '2002:7f00:1::1',
      '2002:c0a8:101::',
      '192.88.99.1',
      '0.1.2.3',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
      '198.18.0.1',
      '198.19.255.255',
    ]
  ) assert(isBlockedIp(ip), `${ip} should be blocked`);
});

Deno.test('NAT64 / 6to4 with public embedded IPv4 are allowed', () => {
  assertEquals(isBlockedIp('64:ff9b::808:808'), false);
  assertEquals(isBlockedIp('2002:808:808::'), false);
});

Deno.test('image CDN allowlist', () => {
  assert(isAllowedHost('i.ytimg.com', false, IMAGE_CDN_HOSTS));
  assert(isAllowedHost('scontent-sin6-1.xx.fbcdn.net', false, IMAGE_CDN_HOSTS));
  assert(isAllowedHost('p16-sign-sg.tiktokcdn.com', false, IMAGE_CDN_HOSTS));
  assert(isAllowedHost('scontent.cdninstagram.com', false, IMAGE_CDN_HOSTS));
  assertEquals(isAllowedHost('evil.com', false, IMAGE_CDN_HOSTS), false);
  assertEquals(isAllowedHost('fbcdn.net.evil.com', false, IMAGE_CDN_HOSTS), false);
  assertEquals(isAllowedHost('notfbcdn.net', false, IMAGE_CDN_HOSTS), false);
});

Deno.test('parseDohAnswers filters by record type', () => {
  const json = { Answer: [{ type: 5, data: 'x.example.' }, { type: 1, data: '1.2.3.4' }, { type: 28, data: '::1' }] };
  assertEquals(parseDohAnswers(json, 'A'), ['1.2.3.4']);
  assertEquals(parseDohAnswers(json, 'AAAA'), ['::1']);
  assertEquals(parseDohAnswers({}, 'A'), []);
  assertEquals(parseDohAnswers(null, 'A'), []);
});

Deno.test('blocks private, loopback, link-local, CGNAT, metadata, ULA, mapped', () => {
  for (
    const ip of [
      '10.0.0.1',
      '172.16.5.5',
      '192.168.1.1',
      '127.0.0.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '[::1]',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:10.0.0.1',
      'not-an-ip:::',
    ]
  ) assert(isBlockedIp(ip), `${ip} should be blocked`);
});

Deno.test('allows public addresses', () => {
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assertEquals(isBlockedIp(ip), false, `${ip} should be allowed`);
  }
});

Deno.test('host allowlist incl. subdomains, rejects lookalikes', () => {
  assert(isAllowedHost('youtube.com'));
  assert(isAllowedHost('www.youtube.com'));
  assert(isAllowedHost('m.facebook.com'));
  assert(isAllowedHost('fb.watch'));
  assert(isAllowedHost('vm.tiktok.com'));
  assert(isAllowedHost('www.threads.net'));
  assertEquals(isAllowedHost('evilyoutube.com'), false);
  assertEquals(isAllowedHost('youtube.com.evil.io'), false);
  assertEquals(isAllowedHost('example.com'), false);
  assert(isAllowedHost('example.com', true));
});

Deno.test('isBlockedIp blocks SIIT, documentation and discard ranges', () => {
  assert(isBlockedIp('::ffff:0:808:808'));
  assert(isBlockedIp('2001:db8::1'));
  assert(isBlockedIp('100::1'));
  assertEquals(isBlockedIp('2606:4700::1111'), false);
});
