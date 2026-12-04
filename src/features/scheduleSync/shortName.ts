/** Max length of a competition short name (matches the competition form validation). */
export const SHORT_NAME_MAX = 12;

const SEASON_RE = /\b\d{4}\s*[/-]\s*\d{2,4}\b|\b(?:19|20)\d{2}\b/g;

/**
 * Short name (<= 12 chars) for a competition name. Strips season/year + parentheses, builds initials for
 * multi-word names ("UEFA Champions League" -> "UCL"), keeps single words, then dedupes against `existing`.
 */
export function makeShortName(name: string, existing: readonly (string | null | undefined)[] = []): string {
  const cleaned = (name ?? '').replace(/\([^)]*\)/g, ' ').replace(SEASON_RE, ' ').replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').filter(Boolean);
  let base: string;
  if (words.length === 0) base = (name ?? '').trim().slice(0, SHORT_NAME_MAX) || 'GIAI';
  else if (words.length === 1) base = words[0];
  else base = words.map((w) => (/\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase())).join('');
  base = base.slice(0, SHORT_NAME_MAX);

  const taken = new Set(existing.map((s) => (s ?? '').trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n++) {
    const suffix = String(n);
    const cand = base.slice(0, SHORT_NAME_MAX - suffix.length) + suffix;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
  return base;
}
