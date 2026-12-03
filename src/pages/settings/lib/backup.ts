import { db } from '@/data';
import { COLLECTIONS, type CollectionName, type EntityMap, type NewEntity } from '@/types';

export const BACKUP_APP = 'tv360-sports-content-hub';
export const BACKUP_VERSION = 1;

export interface BackupFile {
  app: string;
  version: number;
  exportedAt: string;
  data: Partial<Record<CollectionName, unknown[]>>;
}

export function buildBackup(): BackupFile {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: Object.fromEntries(COLLECTIONS.map((c) => [c, db.list(c)])),
  };
}

export interface ParsedBackup {
  backup: BackupFile;
  counts: { collection: CollectionName; count: number }[];
  unknown: string[];
}

/** Validate a parsed JSON value as a backup file. Throws Error with Vietnamese message. */
export function parseBackup(json: unknown): ParsedBackup {
  if (!json || typeof json !== 'object') throw new Error('File không phải JSON hợp lệ');
  const obj = json as Partial<BackupFile>;
  const data = (obj.data ?? (obj as unknown)) as Record<string, unknown>;
  if (!data || typeof data !== 'object') throw new Error('Không tìm thấy dữ liệu trong file');
  const counts: ParsedBackup['counts'] = [];
  const unknown: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (!(COLLECTIONS as string[]).includes(k)) {
      if (Array.isArray(v)) unknown.push(k);
      continue;
    }
    if (!Array.isArray(v)) throw new Error(`Collection "${k}" không phải mảng`);
    if (v.some((r) => !r || typeof r !== 'object' || typeof (r as { id?: unknown }).id !== 'string'))
      throw new Error(`Collection "${k}" có bản ghi thiếu id`);
    counts.push({ collection: k as CollectionName, count: v.length });
  }
  if (!counts.length) throw new Error('File không chứa collection nào của ứng dụng');
  return {
    backup: { app: obj.app ?? BACKUP_APP, version: obj.version ?? BACKUP_VERSION, exportedAt: obj.exportedAt ?? '', data: data as BackupFile['data'] },
    counts,
    unknown,
  };
}

/**
 * Replace collections present in the backup with its rows (collections absent from the file are kept).
 * Diff-based (remove missing ids / update existing ids / insert new ids) so the same id is never
 * removed and re-inserted concurrently by the background persistence (important in Supabase mode).
 */
export function restoreBackup(backup: BackupFile): { inserted: number; updated: number; removed: number } {
  const res = { inserted: 0, updated: 0, removed: 0 };
  const present = COLLECTIONS.filter((c) => Array.isArray(backup.data[c]));
  // children first for removal
  for (const c of [...present].reverse()) {
    const keep = new Set((backup.data[c] as { id: string }[]).map((r) => r.id));
    const gone = (db.list(c) as { id: string }[]).map((r) => r.id).filter((id) => !keep.has(id));
    db.removeMany(c, gone, { log: false });
    res.removed += gone.length;
  }
  // parents first for insert/update
  for (const c of present) {
    const rows = backup.data[c] as (EntityMap[typeof c] & { id: string })[];
    const existing = new Map((db.list(c) as { id: string }[]).map((r) => [r.id, JSON.stringify(r)]));
    const fresh = rows.filter((r) => !existing.has(r.id));
    // only touch rows that actually differ (each update is persisted individually)
    for (const r of rows.filter((x) => existing.has(x.id) && existing.get(x.id) !== JSON.stringify(x))) {
      const { id, createdAt: _c, ...patch } = r as unknown as { id: string; createdAt?: string } & Record<string, unknown>;
      void _c;
      db.update(c, id, patch as never, { log: false });
      res.updated++;
    }
    db.insertMany(c, fresh as unknown as NewEntity<typeof c>[], { log: false });
    res.inserted += fresh.length;
  }
  db.log('appSettings', 'backup', 'import', {
    note: `Khôi phục bản sao lưu: thêm ${res.inserted}, cập nhật ${res.updated}, xóa ${res.removed} bản ghi`,
  });
  return res;
}
