import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { csvToGrid, fetchGvizGrid } from './gviz';
import { durationMinutes, findHeaderRow, HOT_YELLOW_RATIO, inferDateFrom, parseSchedule, parseScheduleDetailed } from './parseSchedule';
import { fetchSheetsApiGrid, gridFromApiResponse, sheetsApiUrl, type SheetsApiResponse } from './sheetsApi';
import { makeSyncKey } from './syncKey';
import type { GridCell, SheetGrid } from './types';
import { isYellow, isYellowFormat } from './yellow';

const fixture = (name: string) => readFileSync(resolve(__dirname, '__fixtures__', name), 'utf8');
const csvGrid = () => csvToGrid(fixture('sheet.csv'));
const apiJson = () => JSON.parse(fixture('sheetsApi.json')) as SheetsApiResponse;

const c = (text: string, yellow = false): GridCell => ({ text, yellow });
const HEADER: GridCell[] = ['STT', 'Giải đấu ', 'Vòng/Bảng ', 'Trận ', 'Ngày ', 'Thứ ', 'Thời gian bắt đầu ', 'Thời gian kết thúc '].map((t) => c(t));
/** `yellow`: true = whole row, false = none, number[] = only those column indexes. */
const row = (comp: string, title: string, date: string, start: string, end: string, yellow: boolean | number[] = false): GridCell[] =>
  ['1', comp, 'X', title, date, 'T2', start, end].map((t, i) => c(t, Array.isArray(yellow) ? yellow.includes(i) : yellow));
const gridOf = (...rows: GridCell[][]): SheetGrid => [HEADER, ...rows];

describe('isYellow', () => {
  it.each([
    ['#ffff00', { red: 1, green: 1 }],
    ['#fff2cc', { red: 1, green: 0.9490196, blue: 0.8 }],
    ['#ffd966', { red: 1, green: 0.8509804, blue: 0.4 }],
  ])('accepts %s (missing keys = 0)', (_n, color) => {
    expect(isYellow(color)).toBe(true);
  });

  it('rejects white, #fce5cd, none and dark colors', () => {
    expect(isYellow({ red: 1, green: 1, blue: 1 })).toBe(false);
    expect(isYellow({ red: 0.9882353, green: 0.8980392, blue: 0.8039216 })).toBe(false);
    expect(isYellow({})).toBe(false);
    expect(isYellow(undefined)).toBe(false);
    expect(isYellow({ red: 0.5, green: 0.5 })).toBe(false);
  });

  it('prefers backgroundColorStyle.rgbColor over backgroundColor', () => {
    expect(isYellowFormat({ backgroundColor: { red: 1, green: 1, blue: 1 }, backgroundColorStyle: { rgbColor: { red: 1, green: 1 } } })).toBe(true);
    expect(isYellowFormat({ backgroundColor: { red: 1, green: 1 } })).toBe(true);
    expect(isYellowFormat(undefined)).toBe(false);
  });
});

describe('syncKey', () => {
  it('is stable when only time changes, and diacritic/case-insensitive', () => {
    const a = parseSchedule(gridOf(row('Bundesliga', 'A vs B', '1/3/2026', '0:30', '2:30')))[0];
    const b = parseSchedule(gridOf(row('bundesliga', 'a vs b', '1/3/2026', '1:30', '3:30')))[0];
    expect(a.syncKey).toBe(b.syncKey);
    expect(a.startAt).not.toBe(b.startAt);
  });

  it('differs for another date, competition or title', () => {
    const k = makeSyncKey('Bundesliga', '2026-03-01', 'A vs B');
    expect(makeSyncKey('Bundesliga', '2026-03-02', 'A vs B')).not.toBe(k);
    expect(makeSyncKey('La Liga', '2026-03-01', 'A vs B')).not.toBe(k);
    expect(makeSyncKey('Bundesliga', '2026-03-01', 'A vs C')).not.toBe(k);
  });
});

describe('durationMinutes', () => {
  it('handles past-midnight end', () => {
    expect(durationMinutes('23:30', '01:30')).toBe(120);
    expect(durationMinutes('00:30', '02:30')).toBe(120);
    expect(durationMinutes('10:00', null)).toBe(120);
  });
});

describe('parseSchedule on real CSV fixture', () => {
  it('detects the header row (banner in column A, padded headers)', () => {
    expect(findHeaderRow(csvGrid())).toBe(0);
  });

  it('parses about 155 rows, none hot (CSV has no colors)', () => {
    const rows = parseSchedule(csvGrid());
    expect(rows.length).toBeGreaterThanOrEqual(150);
    expect(rows.length).toBeLessThanOrEqual(157);
    expect(rows.some((r) => r.hot)).toBe(false);
    expect(new Set(rows.map((r) => r.syncKey)).size).toBeGreaterThan(rows.length - 5);
  });

  it('parses the first row fully', () => {
    const [r] = parseSchedule(csvGrid());
    expect(r).toMatchObject({
      sheetRow: 2,
      competition: 'Bundesliga',
      title: 'Borussia Dortmund vs Bayern Munich',
      home: 'Borussia Dortmund',
      away: 'Bayern Munich',
      date: '2026-03-01',
      time: '00:30',
      durationMin: 120,
    });
    expect(r.meta['Đầu mối']).toBe('Long');
  });

  it('computes 23:30-1:30 as 120 minutes', () => {
    const r = parseSchedule(csvGrid()).find((x) => x.title === 'Eintracht Frankfurt vs Freiburg');
    expect(r?.time).toBe('23:30');
    expect(r?.durationMin).toBe(120);
  });

  it('keeps F1 rows without "vs" as title-only', () => {
    const r = parseSchedule(csvGrid()).find((x) => x.title === 'Phiên đua tập 1');
    expect(r).toBeDefined();
    expect(r?.home).toBeUndefined();
    expect(r?.away).toBeUndefined();
  });

  it('returns [] when no header row exists', () => {
    expect(parseSchedule([[c('x'), c('y')]])).toEqual([]);
  });
});

describe('merged/empty date inference', () => {
  const { rows, skipped } = parseScheduleDetailed(csvGrid());
  const byRow = (n: number) => rows.find((r) => r.sheetRow === n)!;
  it.each([
    [76, '2026-03-14'], // Chinese GP, Thứ 7, between 14/3 rows
    [120, '2026-03-26'], // VN vs Bangladesh, Thứ 5 after Mon 23/3
    [138, '2026-03-28'], // Spain vs Serbia, Thứ 7, between 28/3 rows
    [149, '2026-03-31'], // VN vs Malaysia, Thứ 3, between 31/3 rows
  ])('infers sheet row %i as %s', (n, date) => {
    expect(byRow(n)).toMatchObject({ date, dateInferred: true });
  });
  it('parses 154 rows with nothing skipped (blank rows are not reported)', () => {
    expect(rows).toHaveLength(154);
    expect(skipped).toEqual([]);
  });
  it('only flags rows whose date was empty', () => {
    expect(rows.filter((r) => r.dateInferred).map((r) => r.sheetRow)).toEqual([76, 120, 138, 149]);
  });
  it('inferDateFrom keeps same weekday, otherwise advances within 7 days', () => {
    expect(inferDateFrom('2026-03-14', 6)).toBe('2026-03-14');
    expect(inferDateFrom('2026-03-23', 4)).toBe('2026-03-26');
    expect(inferDateFrom('2026-03-28', 0)).toBe('2026-03-29');
  });
  it('skips with a reason when there is no previous date or no weekday', () => {
    const g = csvGrid();
    const hdr = g[0];
    const iDate = hdr.findIndex((x) => x.text.trim() === 'Ngày');
    const blankDate = (thu: string) => {
      const cells = g[1].map((x) => ({ ...x }));
      cells[iDate] = { text: '', yellow: false };
      cells[iDate + 1] = { text: thu, yellow: false };
      return cells;
    };
    const noPrev = parseScheduleDetailed([hdr, blankDate('Thứ 7')]);
    expect(noPrev.rows).toEqual([]);
    expect(noPrev.skipped).toHaveLength(1);
    const noThu = parseScheduleDetailed([hdr, g[1], blankDate('')]);
    expect(noThu.rows).toHaveLength(1);
    expect(noThu.skipped[0].reason).toMatch(/thứ/);
  });
});

describe('parseSchedule on Sheets API fixture', () => {
  const rows = () => parseSchedule(gridFromApiResponse(apiJson()));

  it('skips blank rows and flags only yellow rows as hot', () => {
    const r = rows();
    expect(r).toHaveLength(4);
    expect(r.filter((x) => x.hot).map((x) => x.title)).toEqual(['Real Madrid vs Man City']);
  });

  it('#fce5cd is not hot', () => {
    const r = rows();
    expect(r.find((x) => x.competition === 'Formula 1')?.hot).toBe(false);
    expect(r.find((x) => x.title === 'Bundesliga')).toBeUndefined();
  });

  describe('whole-row HOT rule', () => {
    const hot = (yellow: boolean | number[]) => parseSchedule(gridOf(row('L', 'A vs B', '1/3/2026', '1:00', '3:00', yellow)))[0].hot;
    it('exposes the threshold', () => expect(HOT_YELLOW_RATIO).toBe(0.6));
    it('whole yellow row is HOT', () => expect(hot(true)).toBe(true));
    it('only a note/other cell yellow is not HOT', () => expect(hot([2])).toBe(false));
    it('only the title cell yellow is not HOT', () => expect(hot([3])).toBe(false));
    it('row yellow except 1-2 cells is HOT', () => {
      expect(hot([0, 1, 2, 3, 4, 5, 6])).toBe(true);
      expect(hot([1, 2, 3, 4, 5, 6])).toBe(true);
    });
    it('title not yellow means not HOT even if the rest is', () => expect(hot([0, 1, 2, 4, 5, 6, 7])).toBe(false));
  });

  it('keeps sheet row numbers across blank rows', () => {
    expect(rows().map((x) => x.sheetRow)).toEqual([2, 3, 4, 7]);
  });

  it('handles midnight crossing in API data', () => {
    expect(rows().find((x) => x.title === 'Real Madrid vs Man City')?.durationMin).toBe(120);
  });
});

describe('fetchers (mocked, no network)', () => {
  it('fetchSheetsApiGrid calls the v4 URL with key and parses', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => apiJson() });
    const grid = await fetchSheetsApiGrid('SID', 'KEY', fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledWith(sheetsApiUrl('SID', 'KEY'));
    expect(sheetsApiUrl('SID', 'KEY')).toContain('includeGridData=true');
    expect(sheetsApiUrl('SID', 'KEY')).toContain('key=KEY');
    expect(parseSchedule(grid).some((x) => x.hot)).toBe(true);
  });

  it('throws on non-ok responses', async () => {
    const bad = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    await expect(fetchSheetsApiGrid('S', 'K', bad as unknown as typeof fetch)).rejects.toThrow('403');
    await expect(fetchGvizGrid('S', bad as unknown as typeof fetch)).rejects.toThrow('403');
  });

  it('fetchGvizGrid parses CSV text', async () => {
    const text = fixture('sheet.csv');
    const ok = vi.fn().mockResolvedValue({ ok: true, text: async () => text });
    const grid = await fetchGvizGrid('SID', ok as unknown as typeof fetch);
    expect(parseSchedule(grid).length).toBeGreaterThan(100);
    expect(String(ok.mock.calls[0][0])).toContain('tqx=out:csv');
  });
});
