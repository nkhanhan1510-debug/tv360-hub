import { useMemo } from 'react';
import { create } from 'zustand';
import { COLLECTIONS, type AppSettings, type CollectionName, type EntityMap, type ID, type NewEntity, type Patch } from '@/types';
import type { DataAdapter, RemoteChange } from './adapter';
import { sameJson } from '@/lib/sameJson';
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
  /** older activity logs may still exist on the backend */
  activityLogsHasMore: boolean;
}

const emptyData = (): Data => Object.fromEntries(COLLECTIONS.map((c) => [c, []])) as unknown as Data;

export const useDbStore = create<DbState>(() => ({ data: emptyData(), ready: false, error: null, actorId: null, activityLogsHasMore: false }));

export const adapter: DataAdapter = isSupabaseMode && supabase ? createSupabaseAdapter(supabase) : createLocalAdapter();

const NOT_LOGGED: CollectionName[] = ['activityLogs', 'notifications'];
/** Tables added by a later migration: a missing table must not break the whole app load. */
export const OPTIONAL_COLLECTIONS: CollectionName[] = ['matchLiveScores'];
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
  newsletter: { defaultSlots: ['07:00', '17:00'], durationMin: 60, shiftMinutes: 60 },
  retentionMonths: 3,
};

// ---------- persistence error reporting ----------
type ErrListener = (message: string) => void;
const errListeners = new Set<ErrListener>();
/** Subscribe to background persistence errors (the Toast system shows them). */
export const onPersistError = (fn: ErrListener) => {
  errListeners.add(fn);
  return () => errListeners.delete(fn);
};

/** Fire-and-forget persistence; failures are reported + the collection reloaded. Returns `p` (already handled) so callers may await it. */
function persist(c: CollectionName, p: Promise<void>): Promise<void> {
  p.catch((e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[db] persist failed', c, e);
    errListeners.forEach((fn) => fn('Lưu dữ liệu thất bại: ' + msg));
    void reloadCollection(c); // resync with backend
  });
  return p;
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
  /**
   * true (default): one ActivityLog per row (never for activityLogs/notifications).
   * false: no logs. {action, summary}: no per-row logs, ONE summary log row instead.
   */
  log?: boolean | { action: string; summary: string };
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

const shouldLog = (c: CollectionName, o?: MutateOptions) => !NOT_LOGGED.includes(c) && (o?.log === undefined || o.log === true);

/** opts.log = {action, summary} -> a single summary log row. */
function summaryLog(c: CollectionName, o?: MutateOptions) {
  if (!o?.log || o.log === true || NOT_LOGGED.includes(c)) return;
  db.logActivity({ action: o.log.action, entity: c, summary: o.log.summary });
}

type PatchItem<C extends CollectionName> = { id: ID; patch: Patch<C> };
interface UpdateMany {
  <C extends CollectionName>(c: C, patches: PatchItem<C>[], opts?: MutateOptions): EntityMap[C][];
  <C extends CollectionName>(c: C, ids: ID[], patch: Patch<C> | ((row: EntityMap[C]) => Patch<C>), opts?: MutateOptions): EntityMap[C][];
}

type LogEntry = Parameters<typeof writeLogs>[0];

function updateManyImpl(c: CollectionName, a: unknown, b?: unknown, d?: unknown): unknown[] {
  const list = a as (ID | PatchItem<CollectionName>)[];
  const byIdForm = list.length > 0 && typeof list[0] === 'string';
  const opts = (byIdForm ? d : b) as MutateOptions | undefined;
  const rows = useDbStore.getState().data[c] as unknown as (Record<string, unknown> & { id: ID })[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const now = new Date().toISOString();
  const after = new Map<ID, Record<string, unknown> & { id: ID }>();
  const patches: { id: ID; patch: Record<string, unknown> }[] = [];
  const logs: LogEntry = [];
  for (const it of list) {
    const id = typeof it === 'string' ? it : it.id;
    const before = byId.get(id);
    if (!before) continue;
    const patch = (typeof it === 'string' ? (typeof b === 'function' ? (b as (r: unknown) => unknown)(before) : b) : it.patch) as Record<string, unknown>;
    const next = { ...before, ...patch, updatedAt: now };
    after.set(id, next);
    patches.push({ id, patch: { ...patch, updatedAt: now } });
    logs.push({ entity: c, entityId: id, action: opts?.action ?? 'update', before, after: next, note: opts?.note });
  }
  if (!after.size) return [];
  setRows(c, rows.map((r) => after.get(r.id) ?? r) as never);
  const out = [...after.values()];
  persist(c, adapter.updateMany(c, patches as never));
  if (shouldLog(c, opts)) writeLogs(logs);
  summaryLog(c, opts);
  return out;
}

/** Drop empty-string *At fields (e.g. createdAt: '') so they never overwrite a real timestamp on merge. */
function dropEmptyAt<T extends object>(r: T): T {
  return Object.fromEntries(Object.entries(r).filter(([k, v]) => !(k.endsWith('At') && v === ''))) as T;
}

type InsertResult<C extends CollectionName> = { rows: EntityMap[C][]; persisted: Promise<void> };

function insertManyImpl<C extends CollectionName>(c: C, rows: NewEntity<C>[], opts?: MutateOptions): InsertResult<C> {
  if (!rows.length) return { rows: [], persisted: Promise.resolve() };
  const now = new Date().toISOString();
  const created = rows.map((r) => ({ ...r, createdAt: (r as { createdAt?: string }).createdAt || now, updatedAt: (r as { updatedAt?: string }).updatedAt || now, id: r.id ?? uuid() })) as unknown as EntityMap[C][];
  setRows(c, [...(useDbStore.getState().data[c] as EntityMap[C][]), ...created]);
  const persisted = persist(c, adapter.insert(c, created));
  if (shouldLog(c, opts))
    writeLogs(created.map((r) => ({ entity: c, entityId: (r as { id: ID }).id, action: opts?.action ?? 'create', after: r, note: opts?.note })));
  summaryLog(c, opts);
  return { rows: created, persisted };
}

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
    return insertManyImpl(c, rows, opts).rows;
  },

  /**
   * Like insertMany (optimistic local write) but resolves with the created rows only after the adapter write
   * (all chunks, after retry) succeeded; rejects on failure. Use when later writes depend on these rows (FKs).
   */
  async insertManyAsync<C extends CollectionName>(c: C, rows: NewEntity<C>[], opts?: MutateOptions): Promise<EntityMap[C][]> {
    const r = insertManyImpl(c, rows, opts);
    await r.persisted;
    return r.rows;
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

  /**
   * Bulk update: (c, ids, patch | fn, opts) or (c, [{id, patch}], opts). ONE setState; Supabase: grouped partial
   * `.update(patch)` calls (never upsert). Missing ids are skipped. Returns updated rows.
   */
  updateMany: updateManyImpl as UpdateMany,

  /** Insert-or-merge by id (rows must carry id). Persists via upsert: for creates/sync merges, not plain edits (use update/updateMany). One setState, one request per 500 rows (Supabase). */
  upsertMany<C extends CollectionName>(c: C, rows: (Partial<NewEntity<C>> & { id: ID })[], opts?: MutateOptions): EntityMap[C][] {
    if (!rows.length) return [];
    const now = new Date().toISOString();
    const cur = useDbStore.getState().data[c] as (EntityMap[C] & { id: ID })[];
    const byId = new Map(cur.map((r) => [r.id, r]));
    const merged = new Map<ID, EntityMap[C] & { id: ID }>();
    const logs: LogEntry = [];
    for (const r of rows) {
      const before = byId.get(r.id);
      const after = (before ? { ...before, ...dropEmptyAt(r), updatedAt: now } : { ...r, createdAt: (r as { createdAt?: string }).createdAt || now, updatedAt: (r as { updatedAt?: string }).updatedAt || now }) as EntityMap[C] & { id: ID };
      merged.set(r.id, after);
      logs.push({ entity: c, entityId: r.id, action: opts?.action ?? (before ? 'update' : 'create'), before, after, note: opts?.note });
    }
    setRows(c, [...cur.map((r) => merged.get(r.id) ?? r), ...[...merged.values()].filter((r) => !byId.has(r.id))]);
    const out = [...merged.values()];
    persist(c, adapter.upsert(c, out));
    if (shouldLog(c, opts)) writeLogs(logs);
    summaryLog(c, opts);
    return out;
  },

  /** Write ONE summary activity log row (summary -> note, details -> after). */
  logActivity(e: { action: string; entity: CollectionName | string; entityId?: ID; summary: string; details?: unknown }) {
    writeLogs([{ entity: e.entity as CollectionName, entityId: e.entityId ?? e.entity, action: e.action, after: e.details, note: e.summary }]);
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
    summaryLog(c, opts);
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
/** Activity logs are never loaded in full: newest page only, older via loadMoreActivityLogs(). */
export const ACTIVITY_PAGE = 200;
type ActivityLogRow = EntityMap['activityLogs'];

const listFor = <C extends CollectionName>(c: C): Promise<EntityMap[C][]> =>
  c === 'activityLogs' ? (adapter.listActivityLogs({ limit: ACTIVITY_PAGE }) as Promise<EntityMap[C][]>) : adapter.list(c);

export async function reloadCollection(c: CollectionName) {
  try {
    const rows = await listFor(c);
    if (c === 'activityLogs') {
      // keep already-paged older logs; replace the newest window
      const newest = rows as ActivityLogRow[];
      const oldest = newest.length ? newest[newest.length - 1].createdAt : '';
      const older = useDbStore.getState().data.activityLogs.filter((l) => l.createdAt < oldest);
      useDbStore.setState({ activityLogsHasMore: newest.length >= ACTIVITY_PAGE || older.length > 0 });
      setRows('activityLogs', [...older, ...newest]);
    } else setRows(c, rows as never);
  } catch (e) {
    console.error('[db] reload failed', c, e);
  }
}

let loadingMoreLogs = false;
/** Keyset-paginate older activity logs (created_at desc, id desc; page 200). Returns number added. */
export async function loadMoreActivityLogs(): Promise<number> {
  if (loadingMoreLogs || !useDbStore.getState().activityLogsHasMore) return 0;
  loadingMoreLogs = true;
  try {
    const cur = useDbStore.getState().data.activityLogs;
    const oldest = cur.reduce<ActivityLogRow | null>(
      (m, l) => (!m || l.createdAt < m.createdAt || (l.createdAt === m.createdAt && l.id < m.id) ? l : m),
      null,
    );
    const page = await adapter.listActivityLogs({ limit: ACTIVITY_PAGE, before: oldest ? { createdAt: oldest.createdAt, id: oldest.id } : undefined });
    const have = new Set(useDbStore.getState().data.activityLogs.map((l) => l.id));
    const fresh = page.filter((l) => !have.has(l.id));
    useDbStore.setState((s) => ({ data: { ...s.data, activityLogs: [...s.data.activityLogs, ...fresh] }, activityLogsHasMore: page.length >= ACTIVITY_PAGE }));
    return fresh.length;
  } catch (e) {
    console.error('[db] load more logs failed', e);
    return 0;
  } finally {
    loadingMoreLogs = false;
  }
}

/** All activity logs with the given note (e.g. `batch:<id>`), regardless of the 200-row in-memory window. */
export const fetchActivityLogsByNote = (note: string): Promise<ActivityLogRow[]> => adapter.listActivityLogsByNote(note);

export async function loadAll() {
  try {
    const lists = await Promise.all(
      COLLECTIONS.map((c) =>
        OPTIONAL_COLLECTIONS.includes(c)
          ? listFor(c).catch((e) => {
              console.warn('[db] optional collection not loaded (migration not run yet?)', c, e);
              return [];
            })
          : listFor(c),
      ),
    );
    const data = Object.fromEntries(COLLECTIONS.map((c, i) => [c, lists[i]])) as unknown as Data;
    useDbStore.setState({ data, error: null, activityLogsHasMore: data.activityLogs.length >= ACTIVITY_PAGE });
  } catch (e) {
    useDbStore.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}

const timers = new Map<CollectionName, ReturnType<typeof setTimeout>>();
let unsub: (() => void) | null = null;
/** Trailing debounce for full reloads triggered by remote changes without a usable payload. */
export const RELOAD_DEBOUNCE_MS = 1500;

function scheduleReload(c: CollectionName) {
  clearTimeout(timers.get(c));
  timers.set(c, setTimeout(() => void reloadCollection(c), adapter.kind === 'supabase' ? RELOAD_DEBOUNCE_MS : 150));
}

/** Apply one realtime change straight to the store (idempotent: our own optimistic write echoing back is a no-op). */
export function applyRemoteChange(ch: RemoteChange) {
  const c = ch.collection;
  if (!ch.type) return scheduleReload(c);
  const rows = useDbStore.getState().data[c] as { id: ID; updatedAt?: string }[];
  if (ch.type === 'DELETE') {
    if (rows.some((r) => r.id === ch.id)) setRows(c, rows.filter((r) => r.id !== ch.id) as never);
    return;
  }
  const incoming = ch.row as { id: ID; updatedAt?: string };
  const existing = rows.find((r) => r.id === incoming.id);
  if (!existing) return setRows(c, [...rows, incoming] as never);
  if (sameJson(existing, incoming)) return;
  setRows(c, rows.map((r) => (r.id === incoming.id ? incoming : r)) as never);
}

/** Start realtime / cross-tab sync (idempotent). */
export function startSync() {
  if (unsub) return;
  unsub = adapter.subscribe(applyRemoteChange);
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
