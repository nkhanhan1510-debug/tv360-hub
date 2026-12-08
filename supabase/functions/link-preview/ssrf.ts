// SSRF guards for the link-preview Edge Function (Deno). Pure helpers + a guarded fetch.

export const ALLOWED_HOSTS = [
  'youtube.com',
  'youtu.be',
  'facebook.com',
  'fb.watch',
  'instagram.com',
  'tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'threads.net',
  'threads.com',
];

/** Image CDN hosts (suffix match) allowed for thumbnail downloads when generic mode is off. */
export const IMAGE_CDN_HOSTS = [
  'i.ytimg.com',
  'img.youtube.com',
  'fbcdn.net',
  'cdninstagram.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
];

export const MAX_REDIRECTS = 3;
export const FETCH_TIMEOUT_MS = 5000;
export const MAX_HTML_BYTES = 1024 * 1024;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export class PreviewError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
  }
}

/** True when host equals an allowlisted domain or is a subdomain of one. */
export function isAllowedHost(
  hostname: string,
  allowGeneric = false,
  hosts: readonly string[] = ALLOWED_HOSTS,
): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (allowGeneric) return true;
  return hosts.some((d) => host === d || host.endsWith('.' + d));
}

function parseIPv4(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

function isBlockedIPv4(p: number[]): boolean {
  const [a, b] = p;
  if (a === 0 || a === 10 || a === 127) return true; // this-net, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && p[2] === 0) return true; // IETF protocol assignments
  if (a === 192 && b === 88 && p[2] === 99) return true; // 6to4 relay anycast
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

/** Expand an IPv6 literal to 8 16-bit groups, or null if malformed. */
function expandIPv6(input: string): number[] | null {
  let ip = input.toLowerCase();
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  const lastColon = ip.lastIndexOf(':');
  const tail = ip.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    ip = ip.slice(0, lastColon + 1) +
      ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 1) return null;
  const groups = halves.length === 1 ? head : [...head, ...Array(fill).fill('0'), ...rest];
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some(Number.isNaN) ? null : nums;
}

function groupsToV4(hi: number, lo: number): number[] {
  return [hi >> 8, hi & 255, lo >> 8, lo & 255];
}

/** True if the IP (v4 or v6 literal) must never be contacted. Unparseable input is blocked. */
export function isBlockedIp(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, '');
  const v4 = parseIPv4(ip);
  if (v4) return isBlockedIPv4(v4);
  const g = expandIPv6(ip);
  if (!g) return true;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isBlockedIPv4(groupsToV4(g[6], g[7]));
  }
  // IPv4-translated (SIIT) ::ffff:0:a.b.c.d
  if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) return true;
  // Documentation 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
  // Discard-only 100::/64
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
  // Teredo 2001::/32 (obfuscated embedded IPv4; never needed for public sites here)
  if (g[0] === 0x2001 && g[1] === 0) return true;
  // NAT64 local-use 64:ff9b:1::/48
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true;
  // NAT64 64:ff9b::/96 embeds an IPv4
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isBlockedIPv4(groupsToV4(g[6], g[7]));
  }
  // 6to4 2002::/16 embeds an IPv4
  if (g[0] === 0x2002) return isBlockedIPv4(groupsToV4(g[1], g[2]));
  return false;
}

function isIpLiteral(host: string): boolean {
  return parseIPv4(host) !== null || host.includes(':');
}

type DnsType = 'A' | 'AAAA';
const DOH_URL = 'https://cloudflare-dns.com/dns-query';
const DNS_TYPE_CODE: Record<DnsType, number> = { A: 1, AAAA: 28 };

/** Extract answer data of the requested type from an application/dns-json response. */
export function parseDohAnswers(json: unknown, type: DnsType): string[] {
  const answers = (json as { Answer?: unknown } | null)?.Answer;
  if (!Array.isArray(answers)) return [];
  const out: string[] = [];
  for (const a of answers) {
    if (a && typeof a === 'object' && (a as { type?: unknown }).type === DNS_TYPE_CODE[type]) {
      const data = (a as { data?: unknown }).data;
      if (typeof data === 'string') out.push(data);
    }
  }
  return out;
}

async function resolveViaDoh(host: string, type: DnsType, signal?: AbortSignal): Promise<string[]> {
  const res = await fetch(`${DOH_URL}?name=${encodeURIComponent(host)}&type=${type}`, {
    headers: { accept: 'application/dns-json' },
    signal,
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new PreviewError('dns_failed');
  }
  const json: unknown = await res.json();
  const status = (json as { Status?: unknown } | null)?.Status;
  // 0 = NOERROR (possibly NODATA), 3 = NXDOMAIN; anything else (SERVFAIL, REFUSED...) fails closed.
  if (status !== 0 && status !== 3) throw new PreviewError('dns_failed');
  return parseDohAnswers(json, type);
}

/**
 * Returns the addresses for one record type. NotFound/NODATA yields []. Any other failure of
 * Deno.resolveDns (PermissionDenied, TypeError, missing function, ...) falls back to DoH.
 */
async function resolveOne(host: string, type: DnsType, signal?: AbortSignal): Promise<string[]> {
  const resolver = (Deno as { resolveDns?: typeof Deno.resolveDns }).resolveDns;
  if (typeof resolver === 'function') {
    try {
      return await resolver.call(Deno, host, type, { signal });
    } catch (e) {
      if (e instanceof Error && e.name === 'NotFound') return [];
    }
  }
  return resolveViaDoh(host, type, signal);
}

/**
 * Resolve host via DNS (Deno.resolveDns, DoH fallback) and throw if any address is blocked.
 * Fails closed unless BOTH the A and AAAA lookups succeed (or are NotFound/NODATA).
 */
export async function assertPublicHost(hostname: string, signal?: AbortSignal): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (isIpLiteral(host)) {
    if (isBlockedIp(host)) throw new PreviewError('blocked_ip');
    return;
  }
  if (host.toLowerCase() === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new PreviewError('blocked_host');
  }
  const [a, aaaa] = await Promise.allSettled([
    resolveOne(host, 'A', signal),
    resolveOne(host, 'AAAA', signal),
  ]);
  if (a.status !== 'fulfilled' || aaaa.status !== 'fulfilled') throw new PreviewError('dns_failed');
  const ips = [...a.value, ...aaaa.value];
  if (ips.length === 0) throw new PreviewError('dns_failed');
  if (ips.some(isBlockedIp)) throw new PreviewError('blocked_ip');
}

/** Validate scheme/credentials/port/host for one hop. */
export function checkUrlShape(
  u: URL,
  enforceAllowlist: boolean,
  allowGeneric: boolean,
  hosts: readonly string[] = ALLOWED_HOSTS,
): void {
  if (u.protocol !== 'https:') throw new PreviewError('bad_scheme'); // https only (pages, images, redirects)
  if (u.username || u.password) throw new PreviewError('bad_url');
  if (u.port && u.port !== '443') throw new PreviewError('bad_port');
  if (enforceAllowlist && !isAllowedHost(u.hostname, allowGeneric, hosts)) throw new PreviewError('host_not_allowed');
}

export interface SafeFetchOptions {
  /** Apply the host allowlist on every hop (page fetches). Image CDNs pass false. */
  enforceAllowlist: boolean;
  allowGeneric?: boolean;
  /** Host allowlist used when enforceAllowlist is true (default ALLOWED_HOSTS). */
  allowedHosts?: readonly string[];
  maxBytes: number;
  accept?: string;
  /** Require content-type matching this prefix, e.g. 'image/'. */
  contentTypePrefix?: string;
  userAgent?: string;
}

export interface SafeFetchResult {
  bytes: Uint8Array;
  contentType: string;
  finalUrl: string;
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > max) throw new PreviewError('too_large');
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new PreviewError('too_large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/**
 * GET with manual redirects (max 3), every hop re-validated (shape + DNS),
 * one 5s deadline over the whole call, body capped.
 */
export async function safeFetch(startUrl: string, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    let current = startUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      let u: URL;
      try {
        u = new URL(current);
      } catch {
        throw new PreviewError('bad_url');
      }
      checkUrlShape(u, opts.enforceAllowlist, opts.allowGeneric ?? false, opts.allowedHosts);
      await assertPublicHost(u.hostname, ctrl.signal);
      const res = await fetch(u.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'user-agent': opts.userAgent ?? 'Mozilla/5.0 (compatible; TV360LinkPreview/1.0)',
          accept: opts.accept ?? '*/*',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        await res.body?.cancel();
        if (!loc) throw new PreviewError('bad_redirect');
        current = new URL(loc, u).toString();
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new PreviewError('http_' + res.status);
      }
      const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (opts.contentTypePrefix && !contentType.startsWith(opts.contentTypePrefix)) {
        await res.body?.cancel();
        throw new PreviewError('bad_content_type');
      }
      const bytes = await readCapped(res, opts.maxBytes);
      return { bytes, contentType, finalUrl: u.toString() };
    }
    throw new PreviewError('too_many_redirects');
  } catch (e) {
    if (e instanceof PreviewError) throw e;
    if (ctrl.signal.aborted) throw new PreviewError('timeout');
    throw new PreviewError('fetch_failed');
  } finally {
    clearTimeout(timer);
  }
}
