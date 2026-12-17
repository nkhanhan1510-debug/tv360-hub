/**
 * Newsletter items of the board grid (pure, unit-testable).
 * One item per (staff, newsletter) — the same unit as the "N bản tin" workload count —
 * placed in the cell of the duty day of the newsletter time (00:00–05:59 → previous day, like matches).
 */
import type { DateStr, ID, Newsletter, NewsletterTask, NewsletterTaskKind } from '@/types';
import { dutyDateStr, fromLocalInput } from '@/lib/time';

const KIND_ORDER: NewsletterTaskKind[] = ['script', 'voice', 'edit_h', 'edit_v'];

export interface BoardNewsletterItem {
  newsletter: Newsletter;
  staffId: ID;
  /** roles this person holds on the newsletter, in display order */
  kinds: NewsletterTaskKind[];
  /** ISO instant of the newsletter time (VN) */
  at: string;
}

/** Map `${staffId}|${dutyDate}` → newsletter items, only for the given days, sorted by time. */
export function newsletterCellMap(newsletters: Newsletter[], tasks: NewsletterTask[], days: DateStr[]): Map<string, BoardNewsletterItem[]> {
  const daySet = new Set(days);
  const byId = new Map(newsletters.map((n) => [n.id, n]));
  const items = new Map<string, BoardNewsletterItem>();
  for (const t of tasks) {
    if (!t.staffId) continue;
    const n = byId.get(t.newsletterId);
    if (!n) continue;
    const key = `${t.staffId}|${n.id}`;
    const cur = items.get(key);
    if (cur) {
      if (!cur.kinds.includes(t.kind)) cur.kinds.push(t.kind);
    } else {
      items.set(key, { newsletter: n, staffId: t.staffId, kinds: [t.kind], at: fromLocalInput(n.date, n.time) });
    }
  }
  const out = new Map<string, BoardNewsletterItem[]>();
  for (const it of items.values()) {
    const d = dutyDateStr(it.at);
    if (!daySet.has(d)) continue;
    it.kinds.sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b));
    const k = `${it.staffId}|${d}`;
    out.set(k, [...(out.get(k) ?? []), it]);
  }
  out.forEach((list) => list.sort((a, b) => a.at.localeCompare(b.at) || a.newsletter.slotIndex - b.newsletter.slotIndex));
  return out;
}
