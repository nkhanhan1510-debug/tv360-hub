// Pure helpers for index.ts (kept separate so they are unit-testable without Deno.serve).

export const MAX_TITLE_LEN = 300;
export const MAX_ERROR_LEN = 200;
export const MAX_BODY_BYTES = 4096;
export const DEFAULT_DEV_ORIGIN = 'http://localhost:5173';

// C0/C1 controls, zero-width + bidi marks/overrides/isolates, BOM, line/paragraph separators.
const STRIP_CHARS = new RegExp(
  '[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]',
  'g',
);

/** Strip control chars, collapse whitespace, cap length. Returns null if nothing is left. */
export function sanitizeTitle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = Array.from(raw.replace(STRIP_CHARS, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, MAX_TITLE_LEN) // by code points, never splitting a surrogate pair
    .join('')
    .trim();
  return cleaned || null;
}

/** Cap an internal error detail for storage in content_links.fetch_error. */
export function capError(detail: string): string {
  return detail.slice(0, MAX_ERROR_LEN);
}

/**
 * Normalise a configured origin (ALLOWED_ORIGIN / APP_BASE_URL). Returns the dev default when
 * unset, or when invalid (onInvalid is called so the caller can log).
 */
export function resolveAllowedOrigin(
  configured: string | undefined | null,
  onInvalid?: (e: unknown) => void,
): string {
  if (!configured) return DEFAULT_DEV_ORIGIN;
  try {
    const o = new URL(configured).origin;
    if (o === 'null') throw new Error('opaque origin');
    return o;
  } catch (e) {
    onInvalid?.(e);
    return DEFAULT_DEV_ORIGIN;
  }
}

/** CORS headers; Access-Control-Allow-Origin is omitted unless the request origin matches. */
export function buildCorsHeaders(allowedOrigin: string, reqOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'origin',
  };
  if (reqOrigin && reqOrigin === allowedOrigin) headers['access-control-allow-origin'] = allowedOrigin;
  return headers;
}

/** Read a request body as text, rejecting anything over maxBytes. Returns null when too large. */
export async function readBodyCapped(req: Request, maxBytes = MAX_BODY_BYTES): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > maxBytes) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

// ---- Auto-filled metadata helpers (title / published date / duration) ----

const VN_OFFSET_MS = 7 * 3600 * 1000;
const TIKTOK_MIN_MS = Date.UTC(2016, 0, 1);

/** 'YYYY-MM-DD' of an ISO timestamp in Vietnam time (UTC+7). Null when invalid. */
export function vnDateFromIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return vnDateFromMs(ms);
}

function vnDateFromMs(ms: number): string | null {
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + VN_OFFSET_MS);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

const ISO_DURATION_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** ISO-8601 duration (P#DT#H#M#S) to whole seconds; null when invalid/empty. */
export function parseIsoDuration(raw: string | null | undefined): number | null {
  if (!raw || raw === 'P' || raw.endsWith('T')) return null;
  const m = ISO_DURATION_RE.exec(raw);
  if (!m) return null;
  const [d, h, mi, s] = [m[1], m[2], m[3], m[4]].map((x) => (x ? Number(x) : 0));
  if (!m[1] && !m[2] && !m[3] && !m[4]) return null;
  const total = d * 86400 + h * 3600 + mi * 60 + s;
  return Number.isSafeInteger(total) ? total : null;
}

/** Numeric video id from a TikTok URL path (/video/<digits>); null otherwise. */
export function tiktokIdFromUrl(input: string): string | null {
  try {
    const m = /\/video\/(\d{10,25})(?:[/?#]|$)/.exec(new URL(input).pathname + '/');
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** VN date ('YYYY-MM-DD') encoded in a TikTok video id (top bits = unix seconds). */
export function tiktokPublishedVN(id: string | null | undefined): string | null {
  if (!id || !/^\d{10,25}$/.test(id)) return null;
  const ms = Number(BigInt(id) >> 32n) * 1000;
  if (ms < TIKTOK_MIN_MS || ms > Date.now() + 86400000) return null;
  return vnDateFromMs(ms);
}

export const AUTO_FIELD_NAMES = ['title', 'published_at', 'duration_sec', 'thumbnail_url'] as const;
export type AutoFieldName = typeof AUTO_FIELD_NAMES[number];

export interface AutoFieldValues {
  title: string | null;
  published_at: string | null;
  duration_sec: number | null;
  thumbnail_url: string | null;
}

/**
 * Decide which auto fields to write. A field is written only if fetched is non-null AND
 * (current value is null OR the field is already tracked in auto_fields). Written fields
 * are added to auto_fields (deduped). User-set values are never overwritten.
 */
export function mergeAutoFields(
  current: Partial<AutoFieldValues> & { auto_fields?: string[] | null },
  fetched: Partial<AutoFieldValues>,
): { patch: Partial<AutoFieldValues>; autoFields: string[] } {
  const existing = current.auto_fields ?? [];
  const set = new Set(existing);
  const patch: Record<string, string | number> = {};
  for (const f of AUTO_FIELD_NAMES) {
    const next = fetched[f];
    if (next === null || next === undefined) continue;
    if ((current[f] ?? null) === null || existing.includes(f)) {
      patch[f] = next;
      set.add(f);
    }
  }
  return { patch: patch as Partial<AutoFieldValues>, autoFields: [...set] };
}
