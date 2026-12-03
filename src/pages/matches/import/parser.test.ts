import { describe, expect, it } from 'vitest';
import { buildSeed } from '@/data/seed';
import { UNL_SAMPLE_CSV } from '@/data/unlSample';
import { formatVN } from '@/lib/time';
import type { EntityMap } from '@/types';
import {
  applyMapping,
  autoDetectMapping,
  googleSheetCsvUrl,
  parseDateCell,
  parseDelimited,
  parseTimeCell,
  splitTeams,
  stripSeason,
  summarize,
  validateRows,
  yearForSeason,
  type ImportContext,
  type ImportOptions,
} from './parser';

const seed = buildSeed();
const ctx = (matches: EntityMap['matches'][] = []): ImportContext => ({
  sports: seed.sports!,
  competitions: seed.competitions!,
  seasons: seed.seasons!,
  stages: seed.stages!,
  participants: seed.participants!,
  channels: seed.broadcastChannels!,
  staff: seed.staff!,
  matches,
});
const opts: ImportOptions = { mode: 'create', createParticipants: true, createStages: true, createChannels: false };
const HEADER = 'Ngày,Thứ,Giải đấu,Bảng,Trận đấu,Thời gian,Phụ trách,Kênh';

const run = (csv: string, o: Partial<ImportOptions> = {}, matches: EntityMap['matches'][] = []) => {
  const t = parseDelimited(csv);
  return validateRows(applyMapping(t, autoDetectMapping(t.headers)), ctx(matches), { ...opts, ...o });
};

describe('import parser – helpers', () => {
  it('auto-detects Vietnamese headers', () => {
    const m = autoDetectMapping(HEADER.split(','));
    expect(m).toEqual({
      date: 'Ngày',
      weekday: 'Thứ',
      competition: 'Giải đấu',
      stage: 'Bảng',
      title: 'Trận đấu',
      time: 'Thời gian',
      staff: 'Phụ trách',
      channel: 'Kênh',
    });
  });
  it('splits team names with vs / - / v', () => {
    expect(splitTeams('Hà Lan vs Đức')).toEqual(['Hà Lan', 'Đức']);
    expect(splitTeams('Hà Lan - Đức')).toEqual(['Hà Lan', 'Đức']);
    expect(splitTeams('Hà Lan v Đức')).toEqual(['Hà Lan', 'Đức']);
    expect(splitTeams('Bosnia & Herzegovina vs Ba Lan')).toEqual(['Bosnia & Herzegovina', 'Ba Lan']);
    expect(splitTeams('Monaco GP')).toBeNull();
  });
  it('season year inference: Aug–Dec start year, Jan–Jul next year', () => {
    const s = { name: '2026/27', startDate: '2026-08-01' };
    expect(yearForSeason(9, s)).toBe(2026);
    expect(yearForSeason(3, s)).toBe(2027);
    expect(parseDateCell('25/9', s)).toBe('2026-09-25');
    expect(parseDateCell('15/2', s)).toBe('2027-02-15');
    expect(parseDateCell('25/09/2025', s)).toBe('2025-09-25');
    expect(parseDateCell('31/2', s)).toBeNull();
  });
  it('parses times', () => {
    expect(parseTimeCell('1:45')).toBe('01:45');
    expect(parseTimeCell('23:00')).toBe('23:00');
    expect(parseTimeCell('20h')).toBe('20:00');
    expect(parseTimeCell('1h45')).toBe('01:45');
    expect(parseTimeCell('25:00')).toBeNull();
  });
  it('strips season suffix from competition', () => {
    expect(stripSeason('UEFA Nations League 2026/27')).toEqual(['UEFA Nations League', '2026/27']);
    expect(stripSeason('Formula 1')).toEqual(['Formula 1', undefined]);
  });
  it('converts Google Sheet URL to CSV export URL', () => {
    expect(googleSheetCsvUrl('https://docs.google.com/spreadsheets/d/abc_123/edit#gid=456')).toBe(
      'https://docs.google.com/spreadsheets/d/abc_123/export?format=csv&gid=456',
    );
    expect(googleSheetCsvUrl('https://example.com')).toBeNull();
  });
  it('parses tab-separated text pasted from Google Sheets', () => {
    const t = parseDelimited(HEADER.replace(/,/g, '\t') + '\n25/9\tT6\tUEFA Nations League 2026/27\tA2\tHà Lan vs Đức\t1:45\tTú\tTV360+ 5');
    expect(t.headers).toHaveLength(8);
    expect(t.rows[0][4]).toBe('Hà Lan vs Đức');
  });
});

describe('import parser – spec 8.1', () => {
  it('case 11: "25/9 | T6 | … | 1:45" with season 2026/27 → 2026-09-25T01:45+07:00', () => {
    const [r] = run(`${HEADER}\n25/9,T6,UEFA Nations League 2026/27,A2,Hà Lan vs Đức,1:45,Tú,TV360+ 5`);
    expect(r.errors).toEqual([]);
    expect(r.action).toBe('create');
    expect(r.startAt).toBe(new Date('2026-09-25T01:45:00+07:00').toISOString());
    expect(formatVN(r.startAt!, "yyyy-MM-dd'T'HH:mmXXX")).toBe('2026-09-25T01:45+07:00');
    expect(r.homeName).toBe('Hà Lan');
    expect(r.awayName).toBe('Đức');
    expect(r.warnings.some((w) => w.includes('Thứ'))).toBe(false);
  });

  it('case 12: unknown staff → row error, no assignment', () => {
    const [r] = run(`${HEADER}\n25/9,T6,UEFA Nations League 2026/27,A2,Hà Lan vs Đức,1:45,Không Tồn Tại,TV360+ 5`);
    expect(r.action).toBe('error');
    expect(r.errors.some((e) => e.includes('Không Tồn Tại'))).toBe(true);
    expect(r.staffIds).toEqual([]);
  });

  it('unknown competition and channel are errors; weekday mismatch is a warning', () => {
    const [a, b] = run(`${HEADER}\n25/9,T6,Giải Ma,A2,X vs Y,1:45,Tú,TV360+ 5\n25/9,T5,UEFA Nations League 2026/27,A2,Hà Lan vs Đức,1:45,Tú,Kênh Lạ`);
    expect(a.action).toBe('error');
    expect(b.action).toBe('error');
    expect(b.errors.some((e) => e.includes('Kênh Lạ'))).toBe(true);
    expect(b.warnings.some((w) => w.includes('Thứ'))).toBe(true);
  });

  it('full UNL sample → 56 valid rows with correct staff, channel and times', () => {
    const rows = run(UNL_SAMPLE_CSV);
    expect(rows).toHaveLength(56);
    const s = summarize(rows);
    expect(s.error).toBe(0);
    expect(s.create).toBe(56);
    const staffName = (id: string) => seed.staff!.find((x) => x.id === id)!.displayName;
    const chName = (id: string) => seed.broadcastChannels!.find((x) => x.id === id)!.name;
    expect(staffName(rows[0].staffIds[0])).toBe('Tú');
    expect(chName(rows[0].channelIds[0])).toBe('TV360+ 5');
    expect(rows.every((r) => r.stageId)).toBe(true);
    expect(rows.every((r) => r.homeId && r.awayId)).toBe(true);
    const times = new Set(rows.map((r) => formatVN(r.startAt!, 'HH:mm')));
    expect([...times].sort()).toEqual(['01:45', '20:00', '23:00']);
    expect(formatVN(rows[55].startAt!, 'yyyy-MM-dd HH:mm')).toBe('2026-10-07 01:45');
  });

  it('duplicates: create mode → error, update mode → update', () => {
    const existing = seed.matches!;
    const dup = run(UNL_SAMPLE_CSV, {}, existing);
    expect(summarize(dup).error).toBe(56);
    const upd = run(UNL_SAMPLE_CSV, { mode: 'update' }, existing);
    expect(summarize(upd).update).toBe(56);
    expect(upd[0].existingMatchId).toBe(existing[0].id);
  });
});
