import type { CollectionName, EntityMap, ID } from '@/types';

/**
 * Persistence backend. The in-memory zustand store (store.ts) is the source of truth for the UI;
 * adapters persist changes and report remote changes via `subscribe`.
 * Feature code must NOT use adapters directly — use `db` from '@/data/store'.
 */
export interface DataAdapter {
  readonly kind: 'local' | 'supabase';
  list<C extends CollectionName>(collection: C): Promise<EntityMap[C][]>;
  /** Insert one or many full rows (ids already assigned). */
  insert<C extends CollectionName>(collection: C, rows: EntityMap[C] | EntityMap[C][]): Promise<void>;
  update<C extends CollectionName>(collection: C, id: ID, patch: Partial<EntityMap[C]>): Promise<void>;
  /** Remove one or many rows by id. */
  remove(collection: CollectionName, ids: ID | ID[]): Promise<void>;
  /** Patch many rows (partial columns only; never overwrites other columns). Supabase: grouped `.update().in()`. */
  updateMany<C extends CollectionName>(collection: C, items: { id: ID; patch: Partial<EntityMap[C]> }[]): Promise<void>;
  /** All activity logs whose note equals `note` (server-side query in Supabase; full local list in local mode). */
  listActivityLogsByNote(note: string): Promise<EntityMap['activityLogs'][]>;
  /** Upsert full rows by id. For CREATES only (1 request per chunk of <= BULK_CHUNK rows); never use for updates. */
  upsert<C extends CollectionName>(collection: C, rows: EntityMap[C][]): Promise<void>;
  /** Newest-first page of activity logs (keyset on createdAt,id). `before` = oldest row already loaded. */
  listActivityLogs(opts: { limit: number; before?: { createdAt: string; id: ID } }): Promise<EntityMap['activityLogs'][]>;
  /** Called on remote changes (other tab / other user). Returns unsubscribe. */
  subscribe(callback: (change: RemoteChange) => void): () => void;
}

/** Remote change. With `type` + `row`/`id` the store applies it directly; without, the collection must be reloaded. */
export type RemoteChange =
  | { collection: CollectionName; type?: undefined }
  | { collection: CollectionName; type: 'INSERT' | 'UPDATE'; row: { id: ID } }
  | { collection: CollectionName; type: 'DELETE'; id: ID };

/** Max rows per Supabase bulk request. */
export const BULK_CHUNK = 500;
export const chunk = <T>(arr: T[], n = BULK_CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

export const toArray = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);
