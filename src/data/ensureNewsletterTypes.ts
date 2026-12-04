import { db } from './store';

const RENAMES: ReadonlyArray<{ keys: readonly string[]; to: string }> = [
  { keys: ['bản tin bóng đá quốc tế', 'ban tin bong da quoc te'], to: 'Bản tin Sáng' },
  { keys: ['bản tin bóng đá việt nam', 'ban tin bong da viet nam'], to: 'Bản tin Chiều' },
];

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Local mode (idempotent): rename the legacy built-in newsletter types in place (ids kept).
 * Skips when the target name already exists. Never deletes. Returns the number of renamed rows.
 */
export function ensureNewsletterTypes(): number {
  let renamed = 0;
  for (const { keys, to } of RENAMES) {
    for (const t of db.list('newsletterTypes')) {
      if (t.name === to || !keys.includes(norm(t.name))) continue;
      if (db.list('newsletterTypes').some((o) => o.id !== t.id && o.name === to)) continue;
      db.update('newsletterTypes', t.id, { name: to }, { log: false });
      renamed++;
    }
  }
  return renamed;
}
