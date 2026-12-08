// Per-platform thumbnail resolution. Each provider returns an image URL (+ title); the caller
// downloads the image through safeFetch and stores it in the link-thumbs bucket.
import { parseIsoDuration, tiktokIdFromUrl, tiktokPublishedVN, vnDateFromIso } from './helpers.ts';
import { parseOg } from './og.ts';
import { IMAGE_CDN_HOSTS, MAX_HTML_BYTES, MAX_IMAGE_BYTES, PreviewError, safeFetch } from './ssrf.ts';

export interface ProviderResult {
  imageUrl: string | null;
  title: string | null;
  publishedAt?: string | null; // 'YYYY-MM-DD' (VN)
  durationSec?: number | null;
}

export interface ProviderOptions {
  allowGeneric: boolean;
  metaToken?: string;
  youtubeApiKey?: string;
}

const YT_API_HOST = 'www.googleapis.com';

/** Facebook / Instagram / Threads links are filled in manually: no network fetch at all. */
export function isManualOnlyHost(hostname: string): boolean {
  const p = detectProvider(hostname);
  return p === 'facebook' || p === 'instagram';
}

export const DEFAULT_GRAPH_VERSION = 'v21.0';

/** Graph API version: META_GRAPH_VERSION env (vNN.N) or the default. */
export function graphVersion(envValue?: string | null): string {
  return envValue && /^v\d{1,3}\.\d{1,2}$/.test(envValue) ? envValue : DEFAULT_GRAPH_VERSION;
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

function hostIs(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain);
}

/** Extract an 11-char YouTube video id from watch/short/embed/live/youtu.be URLs. */
export function youtubeId(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = u.pathname.split('/')[1] ?? null;
  } else if (hostIs(host, 'youtube.com')) {
    const seg = u.pathname.split('/').filter(Boolean);
    if (seg[0] === 'watch') id = u.searchParams.get('v');
    else if (['shorts', 'embed', 'live', 'v'].includes(seg[0])) id = seg[1] ?? null;
  }
  return id && YT_ID.test(id) ? id : null;
}

export type Provider = 'youtube' | 'tiktok' | 'facebook' | 'instagram' | 'generic';

export function detectProvider(hostname: string): Provider {
  const h = hostname.toLowerCase();
  if (h === 'youtu.be' || hostIs(h, 'youtube.com')) return 'youtube';
  if (hostIs(h, 'tiktok.com')) return 'tiktok';
  if (hostIs(h, 'facebook.com') || h === 'fb.watch') return 'facebook';
  if (hostIs(h, 'instagram.com') || hostIs(h, 'threads.net') || hostIs(h, 'threads.com')) return 'instagram';
  return 'generic';
}

const decoder = new TextDecoder();

async function fetchJson(
  url: string,
  enforceAllowlist: boolean,
  allowedHosts?: readonly string[],
): Promise<Record<string, unknown>> {
  const r = await safeFetch(url, {
    enforceAllowlist,
    allowedHosts,
    maxBytes: MAX_HTML_BYTES,
    accept: 'application/json',
  });
  try {
    const parsed: unknown = JSON.parse(decoder.decode(r.bytes));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new PreviewError('bad_json');
  }
}

async function scrapeOg(url: string, allowGeneric: boolean): Promise<ProviderResult> {
  const r = await safeFetch(url, {
    enforceAllowlist: true,
    allowGeneric,
    maxBytes: MAX_HTML_BYTES,
    accept: 'text/html,application/xhtml+xml',
    contentTypePrefix: 'text/',
  });
  const og = parseOg(decoder.decode(r.bytes), r.finalUrl);
  return { imageUrl: og.image, title: og.title };
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

const TT_SHORT_HOSTS = new Set(['vm.tiktok.com', 'vt.tiktok.com']);

async function tiktokVideoId(url: string): Promise<string | null> {
  const direct = tiktokIdFromUrl(url);
  if (direct) return direct;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!TT_SHORT_HOSTS.has(host)) return null;
  try {
    const r = await safeFetch(url, {
      enforceAllowlist: true,
      maxBytes: MAX_HTML_BYTES,
      accept: 'text/html,application/xhtml+xml',
    });
    return tiktokIdFromUrl(r.finalUrl);
  } catch (e) {
    if (e instanceof PreviewError && e.code === 'blocked_ip') throw e;
    return null;
  }
}

async function tiktok(url: string, o: ProviderOptions): Promise<ProviderResult> {
  let id = await tiktokVideoId(url);
  let res: ProviderResult | null = null;
  try {
    const j = await fetchJson('https://www.tiktok.com/oembed?url=' + encodeURIComponent(url), true);
    id = id ?? str(j.embed_product_id);
    const imageUrl = str(j.thumbnail_url);
    if (imageUrl) res = { imageUrl, title: str(j.title) };
  } catch (e) {
    if (e instanceof PreviewError && e.code === 'blocked_ip') throw e;
  }
  const base = res ?? await scrapeOg(url, o.allowGeneric);
  return { ...base, publishedAt: tiktokPublishedVN(id) };
}

async function youtubeMeta(id: string, apiKey: string | undefined): Promise<Omit<ProviderResult, 'imageUrl'>> {
  if (apiKey) {
    try {
      const api = `https://${YT_API_HOST}/youtube/v3/videos?part=snippet,contentDetails&id=${id}&key=${
        encodeURIComponent(apiKey)
      }`;
      const j = await fetchJson(api, true, [YT_API_HOST]); // key-bearing URL: never logged or surfaced
      const item = Array.isArray(j.items) ? (j.items[0] as Record<string, unknown> | undefined) : undefined;
      const snippet = item?.snippet as Record<string, unknown> | undefined;
      const details = item?.contentDetails as Record<string, unknown> | undefined;
      const title = str(snippet?.title);
      if (title) {
        return {
          title,
          publishedAt: vnDateFromIso(str(snippet?.publishedAt)),
          durationSec: parseIsoDuration(str(details?.duration)),
        };
      }
    } catch {
      // fall through to oembed
    }
  }
  try {
    const j = await fetchJson(
      'https://www.youtube.com/oembed?format=json&url=' +
        encodeURIComponent(`https://www.youtube.com/watch?v=${id}`),
      true,
    );
    return { title: str(j.title) };
  } catch {
    return { title: null };
  }
}

/** Resolve the thumbnail image URL for a link. YouTube needs no page fetch. */
export function resolveThumbnail(url: string, opts: ProviderOptions): Promise<ProviderResult> {
  const host = new URL(url).hostname;
  switch (detectProvider(host)) {
    case 'youtube': {
      const id = youtubeId(url);
      if (!id) throw new PreviewError('bad_youtube_url');
      return youtubeMeta(id, opts.youtubeApiKey).then((m) => ({
        imageUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        ...m,
      }));
    }
    case 'tiktok':
      return tiktok(url, opts);
    case 'facebook':
    case 'instagram':
      throw new PreviewError('manual_only'); // callers short-circuit via isManualOnlyHost first
    default:
      return scrapeOg(url, opts.allowGeneric);
  }
}

export interface DownloadedImage {
  bytes: Uint8Array;
  contentType: string;
  ext: string;
}

/** Detect jpeg/png/webp from magic bytes. GIF and anything else yields null. */
export function sniffImage(b: Uint8Array): { contentType: string; ext: string } | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg' };
  }
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { contentType: 'image/png', ext: 'png' };
  }
  if (
    b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  return null;
}

/**
 * Download an image (DNS-checked, <= 2 MB). Unless generic mode is on, the host (and every
 * redirect hop) must be on the image CDN allowlist. Type is decided by magic bytes.
 */
export async function downloadImage(imageUrl: string, allowGeneric = false): Promise<DownloadedImage> {
  const r = await safeFetch(imageUrl, {
    enforceAllowlist: true,
    allowGeneric,
    allowedHosts: IMAGE_CDN_HOSTS,
    maxBytes: MAX_IMAGE_BYTES,
    accept: 'image/*',
    contentTypePrefix: 'image/',
  });
  const sniffed = sniffImage(r.bytes);
  if (!sniffed) throw new PreviewError('unsupported_image_type');
  return { bytes: r.bytes, ...sniffed };
}
