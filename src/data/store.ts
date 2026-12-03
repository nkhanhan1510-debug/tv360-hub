import { useMemo } from 'react';
import { create } from 'zustand';
import { COLLECTIONS, type AppSettings, type CollectionName, type EntityMap, type ID, type NewEntity, type Patch } from '@/types';
import type { DataAdapter } from './adapter';
import { createLocalAdapter } from './localAdapter';
import { createSupabaseAdapter } from './supabaseAdapter';
import { isSupabaseMode, supabase } from './supabaseClient';

type Data = { [C in CollectionName]: EntityMap[C][] };

interface DbState {
  data: Data;
  ready: boolean;
  error: string | null;
  /** staff id of current user; used as activity log actor */
  actorId: ID | null;
}

const emptyData = (): Data => Object.fromEntries(COLLECTIONS.map((c) => [c, []])) as unknown as Data;

export const useDbStore = create<DbState>(() => ({ data: emptyData(), ready: false, error: null, actorId: null }));

export const adapter: DataAdapter = isSupabaseMode && supabase ? createSupabaseAdapter(supabase) : createLocalAdapter();

const NOT_LOGGED: CollectionName[] = ['activityLogs', 'notifications'];
export const SETTINGS_ID = 'app';

export const DEFAULT_SETTINGS: Omit<AppSettings, 'id' | 'createdAt' | 'updatedAt'> = {
  maxParallelMatches: 2,
  busyDeadlineWeekday: 0,
  busyDeadlineHour: 20,
  reminderHour: 8,
  reminderBeforeMin: 60,
  minRestHours: 0,
  highWorkloadPct: 30,
  requireSwapApproval: true,
  scheduleSync: null,
  newsletter: { defaultSlots: ['07:00', '17:00'], durationMin: 60 },
};

// ---------- persistence error reporting ----------
type ErrListener = (message: string) => void;
const errListeners = new Set<ErrListener>();
/** Subscribe to background persistence errors (the Toast system shows them). */
export const onPersistError = (fn: ErrListener) => {
  errListeners.add(fn);
  return () => errListeners.delete(fn);
};

function persist(c: CollectionName, p: Promise<void>) {
  p.catch((e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[db] persist failed', c, e);
    errListeners.forEach((fn) => fn('Lưu dữ liệu thất bại: ' + msg));
    void reloadCollection(c); // resync with backend
  });
}

// ---------- internals ----------
const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0;
        return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

const setRows = <C extends CollectionName>(c: C, rows: EntityMap[C][]) =>
  useDbStore.setState((s) => ({ data: { ...s.data, [c]: rows } }));

export interface MutateOptions {
  /** write an ActivityLog entry (default true; always false for activityLogs/notifications) */
  log?: boolean;
  /** action label stored in the log (default create/update/delete) */
  action?: string;
  /** free-text note stored in the log (e.g. override reason) */
  note?: string;
}

function writeLogs(entries: { entity: CollectionName; entityId: ID; action: string; before?: unknown; after?: unknown; note?: string }[]) {
  if (!entries.length) return;
  const now = new Date().toISOString();
  const actorId = useDbStore.getState().actorId;
  const rows = entries.map((e) => ({ id: uuid(), createdAt: now, updatedAt: now, actorId, ...e }));
  setRows('activityLogs', [...useDbStore.getState().data.activityLogs, ...rows]);
  persist('activityLogs', adapter.insert('activityLogs', rows));
}

const shouldLog = (c: CollectionName, o?: MutateOptions) => !NOT_LOGGED.includes(c) && o?.log !== false;

// ---------- public API ----------
export const db = {
  /** All rows of a collection (snapshot, non-reactive). */
  list<C extends CollectionName>(c: C): EntityMap[C][] {
    return useDbStore.getState().data[c];
  },

  get<C extends CollectionName>(c: C, id: ID | null | undefined): EntityMap[C] | undefined {
    if (!id) return undefined;
    return (useDbStore.getState().data[c] as { id: ID }[]).find((r) => r.id === id) as EntityMap[C] | undefined;
  },

  /** Insert; id/createdAt/updatedAt auto-filled. Returns created row immediately (persisted in background). */
  insert<C extends CollectionName>(c: C, row: NewEntity<C>, opts?: MutateOptions): EntityMap[C] {
    return db.insertMany(c, [row], opts)[0];
  },

  insertMany<C extends CollectionName>(c: C, rows: NewEntity<C>[], opts?: MutateOptions): EntityMap[C][] {
    if (!rows.length) return [];
    const now = new Date().toISOString();
    const created = rows.map((r) => ({ createdAt: now, updatedAt: now, ...r, id: r.id ?? uuid() })) as unknown as EntityMap[C][];
    setRows(c, [...(useDbStore.getState().data[c] as EntityMap[C][]), ...created]);
    persist(c, adapter.insert(c, created));
    if (shouldLog(c, opts))
      writeLogs(created.map((r) => ({ entity: c, entityId: (r as { id: ID }).id, action: opts?.action ?? 'create', after: r, note: opts?.note })));
    return created;
  },

  /** Shallow-merge patch; updatedAt auto-set. Returns updated row (undefined if not found). */
  update<C extends CollectionName>(c: C, id: ID, patch: Patch<C>, opts?: MutateOptions): EntityMap[C] | undefined {
    const rows = useDbStore.getState().data[c] as (EntityMap[C] & { id: ID })[];
    const before = rows.find((r) => r.id === id);
    if (!before) return undefined;
    const full = { ...patch, updatedAt: new Date().toISOString() } as Partial<EntityMap[C]>;
    const after = { ...before, ...full } as EntityMap[C] & { id: ID };
    setRows(c, rows.map((r) => (r.id === id ? after : r)));
    persist(c, adapter.update(c, id, full));
    if (shouldLog(c, opts)) writeLogs([{ entity: c, entityId: id, action: opts?.action ?? 'update', before, after, note: opts?.note }]);
    return after;
  },

  /** Update many rows with the same patch (or a function computing it). */
  updateMany<C extends CollectionName>(c: C, ids: ID[], patch: Patch<C> | ((row: EntityMap[C]) => Patch<C>), opts?: MutateOptions) {
    return ids.map((id) => {
      const row = db.get(c, id);
      return row ? db.update(c, id, typeof patch === 'function' ? patch(row) : patch, opts) : undefined;
    });
  },

  remove<C extends CollectionName>(c: C, id: ID, opts?: MutateOptions): void {
    db.removeMany(c, [id], opts);
  },

  removeMany<C extends CollectionName>(c: C, ids: ID[], opts?: MutateOptions): void {
    if (!ids.length) return;
    const set = new Set(ids);
    const rows = useDbStore.getState().data[c] as (EntityMap[C] & { id: ID })[];
    const removed = rows.filter((r) => set.has(r.id));
    setRows(c, rows.filter((r) => !set.has(r.id)));
    persist(c, adapter.remove(c, ids));
    if (shouldLog(c, opts)) writeLogs(removed.map((r) => ({ entity: c, entityId: r.id, action: opts?.action ?? 'delete', before: r, note: opts?.note })));
  },

  /** Write a custom activity log entry (e.g. 'publish', 'import', 'override'). */
  log(entity: CollectionName | string, entityId: ID, action: string, extra?: { before?: unknown; after?: unknown; note?: string }) {
    writeLogs([{ entity: entity as CollectionName, entityId, action, ...extra }]);
  },

  /** Current settings merged with defaults. */
  settings(): AppSettings {
    return mergeSettings(useDbStore.getState().data.appSettings);
  },

  updateSettings(patch: Partial<Omit<AppSettings, 'id' | 'createdAt'>>): AppSettings {
    if (db.get('appSettings', SETTINGS_ID)) return db.update('appSettings', SETTINGS_ID, patch)!;
    return db.insert('appSettings', { ...DEFAULT_SETTINGS, ...patch, id: SETTINGS_ID });
  },

  /** Current actor (staff id) used in activity logs. */
  actorId(): ID | null {
    return useDbStore.getState().actorId;
  },
};

function mergeSettings(rows: AppSettings[]): AppSettings {
  const row = rows.find((r) => r.id === SETTINGS_ID) ?? rows[0];
  const now = new Date(0).toISOString();
  const defaults: AppSettings = { id: SETTINGS_ID, createdAt: now, updatedAt: now, ...DEFAULT_SETTINGS };
  return row ? { ...defaults, ...row } : defaults;
}

export const setActor = (id: ID | null) => useDbStore.setState({ actorId: id });

// ---------- loading & sync ----------
export async function reloadCollection(c: CollectionName) {
  try {
    setRows(c, await adapter.list(c));
  } catch (e) {
    console.error('[db] reload failed', c, e);
  }
}

export async function loadAll() {
  try {
    const lists = await Promise.all(COLLECTIONS.map((c) => adapter.list(c)));
    const data = Object.fromEntries(COLLECTIONS.map((c, i) => [c, lists[i]])) as unknown as Data;
    useDbStore.setState({ data, error: null });
  } catch (e) {
    useDbStore.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}

const timers = new Map<CollectionName, ReturnType<typeof setTimeout>>();
let unsub: (() => void) | null = null;

/** Start realtime / cross-tab sync (idempotent). */
export function startSync() {
  if (unsub) return;
  unsub = adapter.subscribe((c) => {
    clearTimeout(timers.get(c));
    timers.set(c, setTimeout(() => void reloadCollection(c), 150));
  });
}

/** Stop realtime / cross-tab sync. */
export function stopSync() {
  unsub?.();
  unsub = null;
  timers.forEach((t) => clearTimeout(t));
  timers.clear();
}

/** Drop all in-memory data (e.g. on sign-out in Supabase mode). */
export const clearData = () => useDbStore.setState({ data: emptyData(), error: null, actorId: null });

export const markReady = () => useDbStore.setState({ ready: true });

// ---------- React hooks ----------
/** Reactive array of all rows in a collection. */
export function useCollection<C extends CollectionName>(c: C): EntityMap[C][] {
  return useDbStore((s) => s.data[c]);
}

/** Reactive single row by id (undefined if missing). */
export function useEntity<C extends CollectionName>(c: C, id: ID | null | undefined): EntityMap[C] | undefined {
  return useDbStore((s) => (id ? ((s.data[c] as { id: ID }[]).find((r) => r.id === id) as EntityMap[C] | undefined) : undefined));
}

/** Reactive Map id -> row, handy for lookups in tables. */
export function useLookup<C extends CollectionName>(c: C): Map<ID, EntityMap[C]> {
  const rows = useCollection(c);
  return useMemo(() => new Map((rows as (EntityMap[C] & { id: ID })[]).map((r) => [r.id, r])), [rows]);
}

/** Reactive app settings (merged with defaults). */
export function useSettings(): AppSettings {
  const rows = useCollection('appSettings');
  return useMemo(() => mergeSettings(rows), [rows]);
}

export const useDbReady = () => useDbStore((s) => s.ready);
