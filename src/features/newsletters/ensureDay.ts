import { db, reloadCollection } from '@/data/store';
import { isSupabaseMode, supabase } from '@/data/supabaseClient';
import type { DateStr, Newsletter, NewsletterTaskKind } from '@/types';

export const NEWSLETTER_TASK_KINDS: NewsletterTaskKind[] = ['script', 'voice', 'edit_h', 'edit_v'];
const FALLBACK_SLOTS = ['07:00', '17:00'];

const forDay = (date: DateStr) =>
  db.list('newsletters').filter((n) => n.date === date).sort((a, b) => a.slotIndex - b.slotIndex);

const inFlight = new Set<string>();

/** Supabase mode: server-side atomic create (newsletters + 4 tasks), then resync both collections. */
function ensureDayRemote(date: DateStr, slots: string[]) {
  const have = new Set(forDay(date).map((n) => n.slotIndex));
  if (slots.every((_, i) => have.has(i))) return;
  const key = `${date}|${slots.join(',')}`;
  if (inFlight.has(key) || !supabase) return;
  inFlight.add(key);
  void Promise.resolve(supabase.rpc('ensure_newsletter_day', { p_date: date, p_slots: slots }))
    .then(({ error }) => {
      if (error) console.error('[newsletters] ensure_newsletter_day failed', error.message);
    })
    .catch((e: unknown) => console.error('[newsletters] ensure_newsletter_day failed', e))
    .then(() => Promise.all([reloadCollection('newsletters'), reloadCollection('newsletterTasks')]))
    .finally(() => inFlight.delete(key));
}

/**
 * Lazily create the day's newsletters from settings.newsletter.defaultSlots (slotIndex = position).
 * Idempotent: only missing slotIndexes are created; existing rows are never modified.
 * A duplicate-insert (unique date+slot_index) is recovered by the store's persist-error reload;
 * we also reload the collections explicitly when it surfaces synchronously.
 */
export function ensureDay(date: DateStr): Newsletter[] {
  const slots = db.settings().newsletter?.defaultSlots ?? FALLBACK_SLOTS;
  if (isSupabaseMode && supabase) {
    ensureDayRemote(date, slots);
    return forDay(date);
  }
  const have = new Set(forDay(date).map((n) => n.slotIndex));
  const missing = slots.map((time, slotIndex) => ({ time, slotIndex })).filter((s) => !have.has(s.slotIndex));
  if (missing.length) {
    try {
      const created = db.insertMany(
        'newsletters',
        missing.map((s) => ({ date, slotIndex: s.slotIndex, time: s.time, typeId: null, title: null, status: 'draft' as const })),
        { log: false },
      );
      db.insertMany(
        'newsletterTasks',
        created.flatMap((n) => NEWSLETTER_TASK_KINDS.map((kind) => ({ newsletterId: n.id, kind, staffId: null, doneAt: null, doneBy: null }))),
        { log: false },
      );
    } catch (e) {
      console.error('[newsletters] ensureDay failed, reloading', e);
      void reloadCollection('newsletters');
      void reloadCollection('newsletterTasks');
    }
  }
  return forDay(date);
}
