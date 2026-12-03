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
  /** Called with collection name whenever it changes remotely (other tab / other user). Returns unsubscribe. */
  subscribe(callback: (collection: CollectionName) => void): () => void;
}

export const toArray = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);
