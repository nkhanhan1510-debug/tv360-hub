// Minimal Open Graph extraction (no DOM in Deno edge runtime).

export interface OgData {
  image: string | null;
  title: string | null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };

/** Safe fromCodePoint: returns '' (drops the entity) for out-of-range or surrogate code points. */
function safeCodePoint(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '';
  return String.fromCodePoint(n);
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]{1,8});/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d{1,10});/g, (_, d) => safeCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ENTITIES[n]);
}

function parseAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function absolutize(value: string | null, baseUrl: string): string | null {
  if (!value) return null;
  try {
    return new URL(value.trim(), baseUrl).toString();
  } catch {
    return null;
  }
}

/** Linear-time <title> extraction (no backtracking regex). Returns raw inner text or null. */
export function extractTitleTag(html: string): string | null {
  const lower = html.toLowerCase();
  let from = 0;
  for (;;) {
    const open = lower.indexOf('<title', from);
    if (open < 0) return null;
    const next = lower.charAt(open + 6);
    if (next === '>' || next === ' ' || next === '\t' || next === '\n' || next === '\r' || next === '/') {
      const gt = lower.indexOf('>', open + 6);
      if (gt < 0) return null;
      const close = lower.indexOf('</title', gt + 1);
      if (close < 0) return null;
      return html.slice(gt + 1, close);
    }
    from = open + 6;
  }
}

/** Extract og:image (fallback twitter:image) and og:title (fallback <title>). */
export function parseOg(html: string, baseUrl: string): OgData {
  const meta: Record<string, string> = {};
  const tagRe = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    const a = parseAttrs(m[0]);
    const key = (a.property ?? a.name ?? '').toLowerCase();
    if (key && a.content !== undefined && !(key in meta)) meta[key] = a.content;
  }
  const image = meta['og:image'] ?? meta['og:image:secure_url'] ?? meta['og:image:url'] ?? meta['twitter:image'] ?? null;
  let title = meta['og:title'] ?? meta['twitter:title'] ?? null;
  if (!title) {
    const t = extractTitleTag(html);
    title = t !== null ? decodeEntities(t).trim() : null;
  }
  return { image: absolutize(image, baseUrl), title: title?.trim() || null };
}
