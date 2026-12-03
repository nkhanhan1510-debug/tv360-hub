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
