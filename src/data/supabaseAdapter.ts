import type { SupabaseClient } from '@supabase/supabase-js';
import { COLLECTIONS, type CollectionName } from '@/types';
import { toArray, type DataAdapter } from './adapter';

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
const isDateKey = (k: string) => /At$/.test(k);
export function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (isDateKey(k) && typeof v === 'string' && v) {
      const d = new Date(v);
      out[k] = Number.isNaN(d.getTime()) ? v : d.toISOString();
    } else out[k] = v;
  }
  return out;
}
/** '' in uuid FK columns makes Postgres reject the write — send null instead. */
export function prepareRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = /(Id|^id)$/.test(k) && v === '' ? null : v;
  return out;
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
        const { data, error } = await sb.from(tableOf(c)).select('*').range(from, from + page - 1);
        fail('list', c, error);
        out.push(...(data ?? []));
        if (!data || data.length < page) break;
      }
      return out.map((r) => normalizeRow(mapKeys(r, toCamel))) as never;
    },
    async insert(c, rows) {
      const { error } = await sb.from(tableOf(c)).insert(toArray(rows).map((r) => mapKeys(prepareRow(r as never), toSnake)));
      fail('insert', c, error);
    },
    async update(c, id, patch) {
      const { error } = await sb.from(tableOf(c)).update(mapKeys(prepareRow(patch as never), toSnake)).eq('id', id);
      fail('update', c, error);
    },
    async remove(c, ids) {
      const { error } = await sb.from(tableOf(c)).delete().in('id', toArray(ids));
      fail('remove', c, error);
    },
    subscribe(cb) {
      const channel = sb
        .channel('tv360hub-db')
        .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
          const c = collectionOf.get(payload.table);
          if (c) cb(c);
        })
        .subscribe();
      return () => {
        void sb.removeChannel(channel);
      };
    },
  };
}
