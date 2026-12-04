import { normCompetition } from './competitionAlias';
import { norm } from '@/pages/matches/lib/pure';

/** cyrb53 — small synchronous, dependency-free 53-bit string hash (used instead of async sha1). */
export function hashString(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return n.toString(16).padStart(14, '0');
}

/** Stable key: hash(norm(competition)|date|norm(title)). Time is deliberately excluded. */
export function makeSyncKey(competition: string, date: string, title: string): string {
  return hashString(`${normCompetition(competition)}|${date}|${norm(title)}`);
}
