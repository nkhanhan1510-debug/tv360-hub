import type { SupabaseClient } from '@supabase/supabase-js';
import { COLLECTIONS, type CollectionName } from '@/types';
import { BULK_CHUNK, chunk, toArray, type DataAdapter } from './adapter';
import { withRetry } from './retry';

/** camelCase -> snake_case */
export const toSnake = (s: string) => s.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase());
/** snake_case -> camelCase */
export const toCamel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** Table name for a collection, e.g. busySlots -> busy_slots. */
export const tableOf = (c: CollectionName) => toSnake(c);
const collectionOf = new Map(COLLECTIONS.map((c) => [tableOf(c), c]));

/** Top-level key conversion only (jsonb contents are kept as-is). */
const mapKeys = (obj: Record<string, unknown>, fn: (k: string) => string) =>
  Object.fromEntries(Object.entries(obj).map(([k, v]) => [fn(k), v === undefined ? null : v]));

/** timestamptz columns come back as '2026-09-25 01:45:00+07' / '+00:00' — normalise to ISO 'Z' so string compare/sort works. */
/** `date` columns (e.g. content_links.published_at) are plain 'YYYY-MM-DD' — never turn them into timestamps. */
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDateKey = (k: string) => /At$/.test(k);
export function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (isDateKey(k) && typeof v === 'string' && v && !PLAIN_DATE.test(v)) {
      const d = new Date(v);
      out[k] = Number.isNaN(d.getTime()) ? v : d.toISOString();
    } else out[k] = v;
  }
  return out;
}
/** '' in uuid FK / timestamptz (*At) columns makes Postgres reject the write — send null instead. */
export function prepareRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = (/(Id|^id)$/.test(k) || /At$/.test(k)) && v === '' ? null : v;
  return out;
}

const fromDb = (r: Record<string, unknown>) => normalizeRow(mapKeys(r, toCamel));
const toDb = (r: unknown) => mapKeys(prepareRow(r as never), toSnake);

/**
 * Supabase persistence. Every request goes through withRetry (network errors, 5xx/408/429; 3 attempts).
 * Bulk writes send ONE request per chunk of BULK_CHUNK (500) rows.
 * Bulk update (updateMany) sends ONLY patch columns: identical patches -> one `.update(patch).in('id', ids)` per
 * <=200 ids, distinct patches -> per-row `.update().eq()` (concurrency 6). Never upsert for updates (a full-row
 * upsert would overwrite concurrent edits and resurrect deleted rows). `upsert` is for creates only.
 */
const UPDATE_IN_CHUNK = 200;
const UPDATE_CONCURRENCY = 6;
async function runLimited(jobs: (() => Promise<void>)[], limit: number): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) await jobs[next++]();
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
}

export function createSupabaseAdapter(sb: SupabaseClient): DataAdapter {
  const fail = (op: string, c: CollectionName, error: { message: string } | null) => {
    if (error) throw new Error(`[${op} ${c}] ${error.message}`);
  };
  return {
    kind: 'supabase',
    async list(c) {
      const out: Record<string, unknown>[] = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        const { data, error } = await withRetry(() => sb.from(tableOf(c)).select('*').range(from, from + page - 1));
        fail('list', c, error);
        out.push(...(data ?? []));
        if (!data || data.length < page) break;
      }
      return out.map(fromDb) as never;
    },
    async listActivityLogs({ limit, before }) {
      const { data, error } = await withRetry(() => {
        let q = sb.from('activity_logs').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
        if (before) q = q.or(`created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`);
        return q;
      });
      fail('list', 'activityLogs', error);
      return (data ?? []).map(fromDb) as never;
    },
    async insert(c, rows) {
      for (const part of chunk(toArray(rows))) {
        const { error } = await withRetry(() => sb.from(tableOf(c)).insert(part.map(toDb)), undefined, { duplicateIsSuccess: true });
        fail('insert', c, error);
      }
    },
    async upsert(c, rows) {
      for (const part of chunk(rows, BULK_CHUNK)) {
        const { error } = await withRetry(() => sb.from(tableOf(c)).upsert(part.map(toDb), { onConflict: 'id' }), undefined, { duplicateIsSuccess: true });
        fail('upsert', c, error);
      }
    },
    async updateMany(c, items) {
      const groups = new Map<string, { patch: Record<string, unknown>; ids: string[] }>();
      for (const it of items) {
        const patch = toDb(it.patch);
        const k = JSON.stringify(patch);
        const g = groups.get(k);
        if (g) g.ids.push(it.id);
        else groups.set(k, { patch, ids: [it.id] });
      }
      const jobs: (() => Promise<void>)[] = [];
      for (const { patch, ids } of groups.values()) {
        if (ids.length === 1) {
          jobs.push(async () => {
            const { error } = await withRetry(() => sb.from(tableOf(c)).update(patch).eq('id', ids[0]));
            fail('update', c, error);
          });
        } else {
          for (const part of chunk(ids, UPDATE_IN_CHUNK))
            jobs.push(async () => {
              const { error } = await withRetry(() => sb.from(tableOf(c)).update(patch).in('id', part));
              fail('update', c, error);
            });
        }
      }
      await runLimited(jobs, UPDATE_CONCURRENCY);
    },
    async listActivityLogsByNote(note) {
      const out: Record<string, unknown>[] = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        const { data, error } = await withRetry(() =>
          sb.from('activity_logs').select('*').eq('note', note).order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, from + page - 1),
        );
        fail('list', 'activityLogs', error);
        out.push(...(data ?? []));
        if (!data || data.length < page) break;
      }
      return out.map(fromDb) as never;
    },
    async update(c, id, patch) {
      const { error } = await withRetry(() => sb.from(tableOf(c)).update(toDb(patch)).eq('id', id));
      fail('update', c, error);
    },
    async remove(c, ids) {
      for (const part of chunk(toArray(ids))) {
        const { error } = await withRetry(() => sb.from(tableOf(c)).delete().in('id', part));
        fail('remove', c, error);
      }
    },
    subscribe(cb) {
      const channel = sb
        .channel('tv360hub-db')
        .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
          const c = collectionOf.get(payload.table);
          if (!c) return;
          if (payload.eventType === 'DELETE') {
            const id = (payload.old as { id?: string } | null)?.id;
            return cb(id ? { collection: c, type: 'DELETE', id } : { collection: c });
          }
          const raw = payload.new as Record<string, unknown> | null;
          // Realtime may omit oversized columns -> partial row would corrupt the store; fall back to reload.
          if (!raw || typeof raw.id !== 'string' || (payload.errors && payload.errors.length)) return cb({ collection: c });
          cb({ collection: c, type: payload.eventType, row: fromDb(raw) as { id: string } });
        })
        .subscribe();
      return () => {
        void sb.removeChannel(channel);
      };
    },
  };
}
