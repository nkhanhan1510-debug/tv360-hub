/**
 * Pure import parser (spec 3.4). No store / React imports — fully unit-testable.
 * Flow: text/xlsx -> SheetTable -> (mapping) -> RawRow[] -> validateRows(ctx) -> ImportRow[]
 */
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { fromLocalInput, weekdayVN } from '@/lib/time';
import type {
  BroadcastChannel,
  Competition,
  EventKind,
  ID,
  Match,
  Participant,
  Season,
  Sport,
  Stage,
  Staff,
} from '@/types';
import { findDuplicates, norm } from '../lib/pure';

// ---------- table sources ----------
export interface SheetTable {
  name: string;
  headers: string[];
  rows: string[][];
}

const cell = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).trim();

function toTable(name: string, matrix: unknown[][]): SheetTable {
  const nonEmpty = matrix.map((r) => r.map(cell)).filter((r) => r.some((c) => c !== ''));
  if (!nonEmpty.length) return { name, headers: [], rows: [] };
  // header row = first row with >= 2 non-empty cells
  const hIdx = Math.max(0, nonEmpty.findIndex((r) => r.filter(Boolean).length >= 2));
  const headers = nonEmpty[hIdx].map((h, i) => h || `Cột ${i + 1}`);
  const rows = nonEmpty.slice(hIdx + 1).map((r) => headers.map((_, i) => r[i] ?? ''));
  return { name, headers, rows };
}

/** Parse CSV or tab-separated text (pasted from Google Sheets). Delimiter auto-detected. */
export function parseDelimited(text: string, name = 'Dữ liệu dán'): SheetTable {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
  const res = Papa.parse<string[]>(clean, { delimiter, skipEmptyLines: 'greedy' });
  return toTable(name, res.data as unknown[][]);
}

/** Parse an .xlsx/.xls/.csv workbook into one table per sheet. */
export function parseWorkbook(data: ArrayBuffer): SheetTable[] {
  const wb = XLSX.read(data, { type: 'array', cellDates: false });
  return wb.SheetNames.map((n) => {
    const ws = wb.Sheets[n];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
    return toTable(n, matrix);
  }).filter((t) => t.headers.length > 0);
}

/** Convert a Google Sheets URL to its CSV export URL (keeps gid). Returns null if not a Sheets URL. */
export function googleSheetCsvUrl(url: string): string | null {
  const m = url.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!m) return null;
  const gid = url.match(/[#&?]gid=(\d+)/)?.[1] ?? '0';
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`;
}

// ---------- column mapping ----------
export type ImportField =
  | 'date'
  | 'weekday'
  | 'competition'
  | 'stage'
  | 'title'
  | 'home'
  | 'away'
  | 'time'
  | 'staff'
  | 'channel'
  | 'duration'
  | 'note';

export const IMPORT_FIELDS: { key: ImportField; label: string; required?: boolean; hint?: string }[] = [
  { key: 'date', label: 'Ngày', required: true, hint: '25/9, 25/09/2026, 2026-09-25' },
  { key: 'weekday', label: 'Thứ', hint: 'Dùng để đối chiếu (T2…CN)' },
  { key: 'competition', label: 'Giải đấu', hint: 'Có thể chọn giải mặc định nếu không có cột' },
  { key: 'stage', label: 'Bảng / Vòng / Chặng' },
  { key: 'title', label: 'Trận đấu / Sự kiện', hint: '"Hà Lan vs Đức", "A - B", "A v B"' },
  { key: 'home', label: 'Đội nhà (cột riêng)' },
  { key: 'away', label: 'Đội khách (cột riêng)' },
  { key: 'time', label: 'Thời gian', required: true, hint: '1:45, 23:00, 20h' },
  { key: 'staff', label: 'Phụ trách', hint: 'Tên hiển thị, nhiều người cách nhau bởi dấu phẩy' },
  { key: 'channel', label: 'Kênh', hint: 'Tên kênh, nhiều kênh cách nhau bởi dấu phẩy' },
  { key: 'duration', label: 'Thời lượng (phút)' },
  { key: 'note', label: 'Ghi chú' },
];

export type ColumnMapping = Partial<Record<ImportField, string>>;

const SYNONYMS: Record<ImportField, string[]> = {
  date: ['ngay', 'date', 'ngay thi dau', 'ngay dien ra'],
  weekday: ['thu', 'weekday', 'day', 'thu trong tuan'],
  competition: ['giai dau', 'giai', 'competition', 'league', 'tournament'],
  stage: ['bang', 'vong', 'stage', 'group', 'round', 'chang', 'bang dau', 'vong dau'],
  title: ['tran dau', 'tran', 'match', 'su kien', 'event', 'title', 'tieu de', 'cap dau'],
  home: ['doi nha', 'home', 'home team', 'chu nha'],
  away: ['doi khach', 'away', 'away team', 'khach'],
  time: ['thoi gian', 'gio', 'time', 'kick off', 'kickoff', 'gio thi dau', 'gio bat dau'],
  staff: ['phu trach', 'nguoi phu trach', 'staff', 'truc', 'nguoi truc', 'producer'],
  channel: ['kenh', 'channel', 'kenh phat song', 'kenh phat'],
  duration: ['thoi luong', 'duration', 'so phut'],
  note: ['ghi chu', 'note', 'notes'],
};

/** Auto-detect mapping from Vietnamese/English headers. */
export function autoDetectMapping(headers: string[]): ColumnMapping {
  const out: ColumnMapping = {};
  const used = new Set<string>();
  const nh = headers.map((h) => ({ h, n: norm(h) }));
  // pass 1: exact
  for (const f of Object.keys(SYNONYMS) as ImportField[]) {
    const hit = nh.find((x) => !used.has(x.h) && SYNONYMS[f].includes(x.n));
    if (hit) {
      out[f] = hit.h;
      used.add(hit.h);
    }
  }
  // pass 2: startsWith (longer synonyms only, avoid "thu" eating everything)
  for (const f of Object.keys(SYNONYMS) as ImportField[]) {
    if (out[f]) continue;
    const hit = nh.find((x) => !used.has(x.h) && SYNONYMS[f].some((s) => s.length >= 4 && x.n.startsWith(s)));
    if (hit) {
      out[f] = hit.h;
      used.add(hit.h);
    }
  }
  return out;
}

export type RawRow = Partial<Record<ImportField, string>>;

/** Apply mapping to a table → raw rows (field -> cell text). */
export function applyMapping(table: SheetTable, mapping: ColumnMapping): RawRow[] {
  const idx = Object.fromEntries(
    (Object.entries(mapping) as [ImportField, string | undefined][])
      .filter(([, h]) => !!h)
      .map(([f, h]) => [f, table.headers.indexOf(h!)]),
  ) as Partial<Record<ImportField, number>>;
  return table.rows.map((r) => {
    const o: RawRow = {};
    for (const [f, i] of Object.entries(idx) as [ImportField, number][]) if (i >= 0) o[f] = (r[i] ?? '').trim();
    return o;
  });
}

// ---------- value parsers ----------
import { parseDateCell, parseTimeCell, splitTeams, yearForSeason } from '@/lib/scheduleParsing';

export { yearForSeason, parseDateCell, parseTimeCell, splitTeams };

/** Strip a season suffix ("2026/27", "2026-2027", "2026") from a competition name. Returns [base, seasonText?]. */
export function stripSeason(name: string): [string, string | undefined] {
  const m = name.match(/\s*[-–(]?\s*((?:mùa\s*)?(\d{4})(?:\s*[/-]\s*(\d{2,4}))?)\s*\)?\s*$/i);
  if (!m || m.index === undefined || m.index === 0) return [name.trim(), undefined];
  const season = m[3] ? `${m[2]}/${m[3]}` : m[2];
  return [name.slice(0, m.index).trim(), season];
}

const splitList = (s: string | undefined) =>
  (s ?? '')
    .split(/[,;\n]|\s+và\s+/i)
    .map((x) => x.trim())
    .filter(Boolean);

// ---------- validation ----------
export interface ImportContext {
  sports: Sport[];
  competitions: Competition[];
  seasons: Season[];
  stages: Stage[];
  participants: Participant[];
  channels: BroadcastChannel[];
  staff: Staff[];
  /** existing matches for duplicate / update detection */
  matches: Match[];
}

export interface ImportOptions {
  /** used when no competition column or cell is empty */
  defaultCompetitionId?: ID | null;
  /** force a season (used to infer the year); otherwise season suffix in name / current season */
  seasonId?: ID | null;
  mode: 'create' | 'update';
  /** allow auto-creating missing catalog entries */
  createParticipants: boolean;
  createStages: boolean;
  createChannels: boolean;
  /** fallback year if no season */
  fallbackYear?: number;
}

export type RowAction = 'create' | 'update' | 'skip' | 'error';

export interface ImportRow {
  /** index into raw rows */
  index: number;
  raw: RawRow;
  action: RowAction;
  errors: string[];
  warnings: string[];
  competitionId?: ID;
  seasonId?: ID | null;
  stageId?: ID | null;
  /** stage name to create */
  newStage?: string;
  date?: string;
  time?: string;
  startAt?: string;
  title: string;
  eventKind: EventKind;
  homeName?: string;
  awayName?: string;
  homeId?: ID | null;
  awayId?: ID | null;
  /** participant names to create */
  newParticipants: string[];
  staffIds: ID[];
  channelIds: ID[];
  /** channel names to create */
  newChannels: string[];
  durationMin?: number;
  note?: string;
  existingMatchId?: ID;
}

export interface MissingCatalog {
  participants: string[];
  stages: string[];
  channels: string[];
}

function makeFinder<T>(items: T[], keys: (t: T) => (string | undefined | null)[]) {
  const map = new Map<string, T>();
  for (const it of items) for (const k of keys(it)) if (k && !map.has(norm(k))) map.set(norm(k), it);
  return (s: string) => map.get(norm(s));
}

/** Validate raw rows against the catalog. `skipped` = indices the user chose to skip. */
export function validateRows(raw: RawRow[], ctx: ImportContext, opts: ImportOptions, skipped: Set<number> = new Set()): ImportRow[] {
  const sportById = new Map(ctx.sports.map((s) => [s.id, s]));
  const compActive = ctx.competitions.filter((c) => c.isActive !== false);
  const findComp = (name: string): Competition | undefined => {
    const [base] = stripSeason(name);
    const candidates = [name, base];
    for (const cand of candidates) {
      const n = norm(cand);
      if (!n) continue;
      const exact = compActive.find((c) => norm(c.name) === n || norm(c.shortName) === n);
      if (exact) return exact;
    }
    const n = norm(base);
    if (n.length < 3) return undefined;
    const partial = compActive.filter((c) => norm(c.name).includes(n) || n.includes(norm(c.name)));
    return partial.length === 1 ? partial[0] : partial.sort((a, b) => b.name.length - a.name.length)[0];
  };
  const findStaff = makeFinder(
    ctx.staff.filter((s) => s.status !== 'left'),
    (s) => [s.displayName, s.fullName],
  );
  const findChannel = makeFinder(
    ctx.channels.filter((c) => c.isActive !== false),
    (c) => [c.name, c.code],
  );

  const seenKeys = new Map<string, number>();
  const out: ImportRow[] = raw.map((r, index) => {
    const row: ImportRow = {
      index,
      raw: r,
      action: 'create',
      errors: [],
      warnings: [],
      title: (r.title ?? '').trim(),
      eventKind: 'head_to_head',
      newParticipants: [],
      staffIds: [],
      channelIds: [],
      newChannels: [],
    };
    if (skipped.has(index)) {
      row.action = 'skip';
      return row;
    }

    // competition
    const compText = (r.competition ?? '').trim();
    let comp = compText ? findComp(compText) : undefined;
    if (!comp && !compText && opts.defaultCompetitionId) comp = ctx.competitions.find((c) => c.id === opts.defaultCompetitionId);
    if (!comp) row.errors.push(compText ? `Giải "${compText}" không tồn tại` : 'Thiếu giải đấu');
    row.competitionId = comp?.id;
    const sport = comp ? sportById.get(comp.sportId) : undefined;
    row.eventKind = sport?.eventKind ?? 'head_to_head';

    // season
    let season: Season | undefined;
    if (comp) {
      const own = ctx.seasons.filter((s) => s.competitionId === comp!.id);
      const [, seasonText] = stripSeason(compText);
      if (opts.seasonId) season = own.find((s) => s.id === opts.seasonId);
      if (!season && seasonText) season = own.find((s) => norm(s.name).replace(/\s/g, '') === norm(seasonText).replace(/\s/g, ''));
      if (!season) season = own.find((s) => s.isCurrent) ?? own.sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
      if (!season && own.length === 0) row.warnings.push('Giải chưa có mùa giải');
    }
    row.seasonId = season?.id ?? null;

    // date / time
    const date = parseDateCell(r.date ?? '', season, opts.fallbackYear);
    const time = parseTimeCell(r.time ?? '');
    if (!date) row.errors.push(r.date ? `Ngày không hợp lệ: "${r.date}"` : 'Thiếu ngày');
    if (!time) row.errors.push(r.time ? `Giờ không hợp lệ: "${r.time}"` : 'Thiếu giờ');
    row.date = date ?? undefined;
    row.time = time ?? undefined;
    if (date && time) {
      row.startAt = fromLocalInput(date, time);
      const wd = norm(r.weekday).toUpperCase().replace(/\s/g, '');
      const actual = weekdayVN(row.startAt);
      const wdNorm = wd === 'CHUNHAT' || wd === 'C.N' ? 'CN' : wd.replace(/^THU/, 'T');
      if (wd && /^(T[2-7]|CN)$/.test(wdNorm) && wdNorm !== actual) row.warnings.push(`Cột Thứ "${r.weekday}" không khớp ngày (${actual})`);
    }

    // stage
    const stageText = (r.stage ?? '').trim();
    if (stageText && comp) {
      const st = season ? ctx.stages.find((s) => s.seasonId === season!.id && norm(s.name) === norm(stageText)) : undefined;
      if (st) row.stageId = st.id;
      else if (!season) row.warnings.push(`Không thể gán bảng "${stageText}" (giải chưa có mùa)`);
      else if (opts.createStages) {
        row.newStage = stageText;
        row.warnings.push(`Sẽ tạo mới bảng/vòng "${stageText}"`);
      } else row.warnings.push(`Bảng/vòng "${stageText}" chưa có — sẽ bỏ trống`);
    }

    // participants / title
    if (row.eventKind === 'head_to_head') {
      let home = (r.home ?? '').trim();
      let away = (r.away ?? '').trim();
      if ((!home || !away) && row.title) {
        const sp = splitTeams(row.title);
        if (sp) [home, away] = sp;
      }
      if (home && away) {
        row.homeName = home;
        row.awayName = away;
        if (!row.title) row.title = `${home} vs ${away}`;
        const pool = ctx.participants.filter((p) => !comp || p.sportId === comp.sportId);
        const find = makeFinder(pool, (p) => [p.name, p.shortName]);
        for (const [name, key] of [
          [home, 'homeId'],
          [away, 'awayId'],
        ] as const) {
          const p = find(name);
          if (p) row[key] = p.id;
          else if (opts.createParticipants) {
            row[key] = null;
            row.newParticipants.push(name);
          } else {
            row[key] = null;
            row.warnings.push(`Đội "${name}" chưa có trong danh mục`);
          }
        }
        if (row.newParticipants.length) row.warnings.push(`Sẽ tạo mới đội: ${row.newParticipants.join(', ')}`);
      } else if (row.title) {
        row.warnings.push('Không tách được đội nhà / đội khách — dùng làm tiêu đề');
      }
    }
    if (!row.title) row.errors.push('Thiếu tên trận / sự kiện');

    // staff
    for (const name of splitList(r.staff)) {
      const s = findStaff(name);
      if (!s) row.errors.push(`Người phụ trách "${name}" không khớp tên hiển thị`);
      else if (!row.staffIds.includes(s.id)) {
        row.staffIds.push(s.id);
        if (s.status !== 'active') row.warnings.push(`${s.displayName} đang tạm nghỉ`);
      }
    }

    // channels
    for (const name of splitList(r.channel)) {
      const ch = findChannel(name);
      if (ch) {
        if (!row.channelIds.includes(ch.id)) row.channelIds.push(ch.id);
      } else if (opts.createChannels) {
        row.newChannels.push(name);
        row.warnings.push(`Sẽ tạo mới kênh "${name}"`);
      } else row.errors.push(`Kênh "${name}" không tồn tại`);
    }
    if (!r.channel && comp) row.channelIds = [...comp.defaultChannelIds];

    // duration / note
    if (r.duration) {
      const d = parseInt(r.duration, 10);
      if (Number.isFinite(d) && d > 0) row.durationMin = d;
      else row.warnings.push(`Thời lượng "${r.duration}" không hợp lệ — dùng mặc định`);
    }
    if (!row.durationMin) row.durationMin = comp?.defaultDurationMin || sport?.defaultDurationMin || 120;
    row.note = r.note?.trim() || undefined;

    // duplicates
    if (comp && row.startAt) {
      const cand = { competitionId: comp.id, startAt: row.startAt, homeParticipantId: row.homeId, awayParticipantId: row.awayId, title: row.title };
      const dups = findDuplicates(cand, ctx.matches);
      if (dups.length) {
        if (opts.mode === 'update') {
          row.existingMatchId = dups[0].id;
          row.warnings.push('Đã có trận này — sẽ cập nhật');
        } else row.errors.push('Trùng trận đã có (cùng giải + đội + ngày)');
      }
      const key = `${comp.id}|${row.date}|${norm(row.title)}`;
      const prev = seenKeys.get(key);
      if (prev !== undefined) row.errors.push(`Trùng với dòng ${prev + 1} trong file`);
      else seenKeys.set(key, index);
    }

    row.action = row.errors.length ? 'error' : row.existingMatchId ? 'update' : 'create';
    return row;
  });
  return out;
}

/** Catalog entries that will be created by the given (non-error, non-skip) rows. */
export function collectMissing(rows: ImportRow[]): MissingCatalog {
  const ok = rows.filter((r) => r.action === 'create' || r.action === 'update');
  const uniq = (xs: string[]) => [...new Map(xs.map((x) => [norm(x), x])).values()];
  return {
    participants: uniq(ok.flatMap((r) => r.newParticipants)),
    stages: uniq(ok.flatMap((r) => (r.newStage ? [r.newStage] : []))),
    channels: uniq(ok.flatMap((r) => r.newChannels)),
  };
}

export function summarize(rows: ImportRow[]) {
  return {
    total: rows.length,
    create: rows.filter((r) => r.action === 'create').length,
    update: rows.filter((r) => r.action === 'update').length,
    skip: rows.filter((r) => r.action === 'skip').length,
    error: rows.filter((r) => r.action === 'error').length,
    warn: rows.filter((r) => r.action !== 'error' && r.action !== 'skip' && r.warnings.length > 0).length,
  };
}
