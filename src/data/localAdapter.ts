import { COLLECTIONS, type CollectionName, type EntityMap, type ID } from '@/types';
import { toArray, type DataAdapter } from './adapter';

export const STORAGE_PREFIX = 'tv360hub:v1:';
const key = (c: CollectionName) => STORAGE_PREFIX + c;
/** Max rows kept for append-only logs in localStorage. */
const CAP: Partial<Record<CollectionName, number>> = { activityLogs: 3000, notifications: 2000 };

type AnyRow = { id: ID };

function read<C extends CollectionName>(c: C): EntityMap[C][] {
  try {
    const raw = localStorage.getItem(key(c));
    return raw ? (JSON.parse(raw) as EntityMap[C][]) : [];
  } catch {
    return [];
  }
}

function write(c: CollectionName, rows: AnyRow[]) {
  const cap = CAP[c];
  const data = cap && rows.length > cap ? rows.slice(rows.length - cap) : rows;
  try {
    localStorage.setItem(key(c), JSON.stringify(data));
  } catch (e) {
    console.error('[localAdapter] Không ghi được localStorage', c, e);
    throw new Error('Bộ nhớ trình duyệt đã đầy hoặc không khả dụng');
  }
}

export function createLocalAdapter(): DataAdapter {
  return {
    kind: 'local',
    async list(c) {
      return read(c);
    },
    async insert(c, rows) {
      write(c, [...(read(c) as AnyRow[]), ...(toArray(rows) as AnyRow[])]);
    },
    async update(c, id, patch) {
      write(
        c,
        (read(c) as AnyRow[]).map((r) => (r.id === id ? { ...r, ...patch } : r)),
      );
    },
    async updateMany(c, items) {
      const m = new Map(items.map((i) => [i.id, i.patch]));
      write(
        c,
        (read(c) as AnyRow[]).map((r) => (m.has(r.id) ? { ...r, ...m.get(r.id) } : r)),
      );
    },
    async listActivityLogsByNote(note) {
      return read('activityLogs').filter((l) => l.note === note);
    },
    async remove(c, ids) {
      const set = new Set(toArray(ids));
      write(c, (read(c) as AnyRow[]).filter((r) => !set.has(r.id)));
    },
    async upsert(c, rows) {
      const list = rows as unknown as AnyRow[];
      const incoming = new Map(list.map((r) => [r.id, r]));
      const cur = read(c) as AnyRow[];
      const seen = new Set(cur.map((r) => r.id));
      write(c, [...cur.map((r) => incoming.get(r.id) ?? r), ...list.filter((r) => !seen.has(r.id))]);
    },
    async listActivityLogs({ limit, before }) {
      const all = read('activityLogs')
        .slice()
        .sort((a, b) => (b.createdAt === a.createdAt ? b.id.localeCompare(a.id) : b.createdAt.localeCompare(a.createdAt)));
      const rest = before ? all.filter((l) => l.createdAt < before.createdAt || (l.createdAt === before.createdAt && l.id < before.id)) : all;
      return rest.slice(0, limit);
    },
    subscribe(cb) {
      const handler = (e: StorageEvent) => {
        if (!e.key?.startsWith(STORAGE_PREFIX)) return;
        const c = e.key.slice(STORAGE_PREFIX.length) as CollectionName;
        if (COLLECTIONS.includes(c)) cb({ collection: c });
      };
      window.addEventListener('storage', handler);
      return () => window.removeEventListener('storage', handler);
    },
  };
}

/** Remove every app key from localStorage (used by resetAllData in local mode). */
export function clearLocalStorage() {
  for (const c of COLLECTIONS) localStorage.removeItem(key(c));
}
