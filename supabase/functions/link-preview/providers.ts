// Per-platform thumbnail resolution. Each provider returns an image URL (+ title); the caller
// downloads the image through safeFetch and stores it in the link-thumbs bucket.
import { parseOg } from './og.ts';
import { IMAGE_CDN_HOSTS, MAX_HTML_BYTES, MAX_IMAGE_BYTES, PreviewError, safeFetch } from './ssrf.ts';

export interface ProviderResult {
  imageUrl: string | null;
  title: string | null;
}

export interface ProviderOptions {
  allowGeneric: boolean;
  metaToken?: string;
}

export const DEFAULT_GRAPH_VERSION = 'v21.0';
const GRAPH_HOST = 'graph.facebook.com';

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
  if (hostIs(h, 'instagram.com') || hostIs(h, 'threads.net')) return 'instagram';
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

async function tiktok(url: string, o: ProviderOptions): Promise<ProviderResult> {
  try {
    const j = await fetchJson('https://www.tiktok.com/oembed?url=' + encodeURIComponent(url), true);
    const imageUrl = str(j.thumbnail_url);
    if (imageUrl) return { imageUrl, title: str(j.title) };
  } catch (e) {
    if (e instanceof PreviewError && e.code === 'blocked_ip') throw e;
  }
  return scrapeOg(url, o.allowGeneric);
}

async function meta(url: string, kind: 'facebook' | 'instagram', o: ProviderOptions): Promise<ProviderResult> {
  if (o.metaToken) {
    const path = kind === 'instagram'
      ? 'instagram_oembed'
      : /\/(videos?|watch|reel)\b/.test(url) || url.includes('fb.watch') ? 'oembed_video' : 'oembed_post';
    const version = graphVersion(Deno.env.get('META_GRAPH_VERSION'));
    const api = `https://${GRAPH_HOST}/${version}/${path}?url=${encodeURIComponent(url)}&access_token=${
      encodeURIComponent(o.metaToken)
    }`;
    try {
      const j = await fetchJson(api, true, [GRAPH_HOST]); // every redirect hop must stay on graph.facebook.com
      const imageUrl = str(j.thumbnail_url);
      if (imageUrl) return { imageUrl, title: str(j.title) ?? str(j.author_name) };
    } catch {
      // fall through to og scrape; never surface the token-bearing URL
    }
  }
  return scrapeOg(url, o.allowGeneric);
}

/** Resolve the thumbnail image URL for a link. YouTube needs no page fetch. */
export function resolveThumbnail(url: string, opts: ProviderOptions): Promise<ProviderResult> {
  const host = new URL(url).hostname;
  switch (detectProvider(host)) {
    case 'youtube': {
      const id = youtubeId(url);
      if (!id) throw new PreviewError('bad_youtube_url');
      return Promise.resolve({ imageUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, title: null });
    }
    case 'tiktok':
      return tiktok(url, opts);
    case 'facebook':
      return meta(url, 'facebook', opts);
    case 'instagram':
      return meta(url, 'instagram', opts);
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
