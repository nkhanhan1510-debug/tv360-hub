import { clearData, loadAll, markReady, startSync, stopSync, useDbStore } from './store';
import { ensureHighlightRoles } from './ensureHighlightRoles';
import { ensureNewsletterTypes } from './ensureNewsletterTypes';
import { ensureProductCatalog } from './ensureProductCatalog';
import { isSupabaseMode } from './supabaseClient';

export * from './store';
export { isSupabaseMode, supabase } from './supabaseClient';

let started: Promise<void> | null = null;
/**
 * Local mode: seed (if empty), load all collections, start cross-tab sync. Called once by <App/>.
 * Supabase mode: no-op — data is loaded per session by AuthProvider via `loadForSession()` (RLS needs a JWT;
 * seeding is done with supabase/seed.sql, never from the client).
 */
export function initData(): Promise<void> {
  if (isSupabaseMode) return Promise.resolve();
  if (!started)
    started = (async () => {
      try {
        const { seedIfEmpty } = await import('./seed');
        await seedIfEmpty();
      } catch (e) {
        console.error('[db] seed failed', e);
      }
      await loadAll();
      ensureHighlightRoles();
      ensureNewsletterTypes();
      ensureProductCatalog();
      startSync();
      markReady();
    })();
  return started;
}

let sessionLoad: Promise<void> | null = null;
let sessionKey: string | null = null;
/**
 * Supabase mode: (re)load everything for the signed-in user and (re)start realtime.
 * Pass `null` on sign-out to stop sync and clear the store. Idempotent per user id.
 */
export function loadForSession(userId: string | null): Promise<void> {
  if (!userId) {
    sessionKey = null;
    sessionLoad = null;
    stopSync();
    clearData();
    markReady();
    return Promise.resolve();
  }
  if (sessionKey === userId && sessionLoad) return sessionLoad;
  sessionKey = userId;
  useDbStore.setState({ ready: false });
  sessionLoad = (async () => {
    stopSync();
    await loadAll();
    startSync();
    markReady();
  })();
  return sessionLoad;
}
