import { db, reloadCollection } from '@/data/store';
import { isSupabaseMode, supabase } from '@/data/supabaseClient';
import type { DateStr, Newsletter, NewsletterTaskKind } from '@/types';

export const NEWSLETTER_TASK_KINDS: NewsletterTaskKind[] = ['script', 'voice', 'edit_h', 'edit_v'];
const FALLBACK_SLOTS = ['07:00', '17:00'];

const forDay = (date: DateStr) =>
  db.list('newsletters').filter((n) => n.date === date).sort((a, b) => a.slotIndex - b.slotIndex);

const inFlight = new Set<string>();

const remoteKey = (date: DateStr, slots: string[]) => `${date}|${slots.join(',')}`;

/**
 * Supabase mode: server-side atomic create (newsletters + 4 tasks) for all dates in parallel,
 * then resync both collections ONCE. `force` skips the "already have all slots" shortcut
 * (used when a task row is missing although the newsletter exists).
 */
async function ensureDaysRemote(dates: DateStr[], slots: string[], force: boolean): Promise<void> {
  const client = supabase;
  if (!client) return;
  const todo = dates.filter((d) => {
    if (inFlight.has(remoteKey(d, slots))) return false;
    if (force) return true;
    const have = new Set(forDay(d).map((n) => n.slotIndex));
    return !slots.every((_, i) => have.has(i));
  });
  if (!todo.length) return;
  for (const d of todo) inFlight.add(remoteKey(d, slots));
  try {
    await Promise.all(
      todo.map((d) =>
        Promise.resolve(client.rpc('ensure_newsletter_day', { p_date: d, p_slots: slots }))
          .then(({ error }) => {
            if (error) console.error('[newsletters] ensure_newsletter_day failed', error.message);
          })
          .catch((e: unknown) => console.error('[newsletters] ensure_newsletter_day failed', e)),
      ),
    );
    await Promise.all([reloadCollection('newsletters'), reloadCollection('newsletterTasks')]);
  } finally {
    for (const d of todo) inFlight.delete(remoteKey(d, slots));
  }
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
    void ensureDaysRemote([date], slots, false);
    return forDay(date);
  }
  return ensureDayLocal(date, slots);
}

function ensureDayLocal(date: DateStr, slots: string[]): Newsletter[] {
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

/**
 * Ensure several days at once. Supabase: one RPC per missing day (parallel), then a single reload.
 * Local: loops the local logic. `force` (Supabase only) re-runs the RPC even when newsletters exist.
 */
export function ensureDays(dates: DateStr[], force = false): Promise<void> {
  const slots = db.settings().newsletter?.defaultSlots ?? FALLBACK_SLOTS;
  if (isSupabaseMode && supabase) return ensureDaysRemote(dates, slots, force);
  for (const d of dates) ensureDayLocal(d, slots);
  return Promise.resolve();
}
