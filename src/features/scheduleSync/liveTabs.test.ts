import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScheduleDetailed, REASON_MONTH_MISMATCH, tabMonth } from './parseSchedule';
import { gridFromApiResponse } from './sheetsApi';
import { parseTabs, REASON_HIDDEN, REASON_NO_HEADER, REASON_PLAN_TAB } from './sheetTabs';
import { SYNC_TAB_EXCLUDE_PATTERN } from './syncConfig';
import type { GridCell, SheetGrid } from './types';
import { swapDayMonthText } from '@/lib/scheduleParsing';

type Fx = Record<string, { values: { formattedValue?: string }[] }[]>;
const fx = JSON.parse(readFileSync(resolve(__dirname, '__fixtures__', 'liveTabs.json'), 'utf8')) as Fx;
const grid = (title: string): SheetGrid => gridFromApiResponse({ sheets: [{ data: [{ rowData: fx[title] }] }] } as never);
const c = (text: string): GridCell => ({ text, yellow: false });
const T3 = 'Lịch trực thể thao tháng 3';

describe('header detection', () => {
  it.each(['Lịch trực thể thao tháng 4', 'Lịch trực thể thao tháng 7', 'BUNDESLIGA'])('parses "Thời gian" start column in %s', (t) => {
    const r = parseScheduleDetailed(grid(t), { tabTitle: t });
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows[0].time).toMatch(/^\d{2}:\d{2}$/);
    expect(r.rows[0].durationMin).toBe(120);
  });
  it.each(['Giờ', 'Giờ bắt đầu', 'THỜI GIAN', 'Thời gian bắt đầu'])('accepts "%s"', (h) => {
    const g: SheetGrid = [
      ['STT', 'Giải đấu', 'Trận', 'Ngày', h].map(c),
      ['1', 'L', 'A vs B', '1/4/2026', '20:00'].map(c),
    ];
    expect(parseScheduleDetailed(g).rows[0].time).toBe('20:00');
  });
  it('still reads an end column when present', () => {
    const r = parseScheduleDetailed(grid(T3), { tabTitle: T3 });
    expect(r.rows[0].durationMin).toBe(120);
  });
});

describe('date sanity (live tháng 3 rows 166-172: "4/1/2026" + Thứ 4)', () => {
  it('swaps d/m to 1/4/2026', () => {
    const r = parseScheduleDetailed(grid(T3), { tabTitle: T3 });
    const bundes = r.rows.find((x) => x.title.startsWith('Bosnia'));
    expect(bundes?.date).toBe('2026-04-01');
    expect(r.rows.every((x) => x.date >= '2026-02-01')).toBe(true);
  });
  it('skips when swapping does not help', () => {
    const g: SheetGrid = [
      ['STT', 'Giải đấu', 'Trận', 'Ngày', 'Thời gian'].map(c),
      ['1', 'L', 'A vs B', '25/1/2026', '20:00'].map(c),
    ];
    const r = parseScheduleDetailed(g, { tabTitle: T3 });
    expect(r.rows).toEqual([]);
    expect(r.skipped[0].reason).toBe(REASON_MONTH_MISMATCH);
  });
  it('skips weekday mismatch', () => {
    const g: SheetGrid = [
      ['STT', 'Giải đấu', 'Trận', 'Ngày', 'Thứ', 'Thời gian'].map(c),
      ['1', 'L', 'A vs B', '10/3/2026', 'Thứ 4', '20:00'].map(c),
    ];
    expect(parseScheduleDetailed(g, { tabTitle: T3 }).skipped[0].reason).toMatch(/thứ/);
  });
  it('helpers', () => {
    expect(tabMonth('Lịch trực thể thao tháng 3')).toBe(3);
    expect(tabMonth('C1-C2-C3')).toBeNull();
    expect(swapDayMonthText('4/1/2026')).toBe('1/4/2026');
    expect(swapDayMonthText('25/1/2026')).toBeNull();
  });
});

describe('tab selection', () => {
  it('syncs visible tabs with a header; skips hidden, plan and header-less tabs with reasons', () => {
    const tabs = [
      { title: T3, grid: grid(T3), hidden: true },
      { title: 'BUNDESLIGA', grid: grid('BUNDESLIGA') },
      { title: 'Kế hoạch tháng 5', grid: grid('BUNDESLIGA') },
      { title: 'LAVER CUP', grid: [[c('x')]] },
    ];
    const r = parseTabs(tabs);
    expect(r.foundTabs).toHaveLength(4);
    expect(r.selectedTabs).toEqual(['BUNDESLIGA', 'LAVER CUP']);
    expect(r.parsedTabs).toEqual(['BUNDESLIGA']);
    expect(r.skippedTabs).toEqual([
      { title: T3, reason: REASON_HIDDEN },
      { title: 'Kế hoạch tháng 5', reason: REASON_PLAN_TAB },
      { title: 'LAVER CUP', reason: REASON_NO_HEADER },
    ]);
    expect(SYNC_TAB_EXCLUDE_PATTERN.test('ke hoach thang 5')).toBe(true);
    expect(SYNC_TAB_EXCLUDE_PATTERN.test('bundesliga')).toBe(false);
  });
  it('empty competition column falls back to the tab title', () => {
    const g: SheetGrid = [
      ['STT', 'Giải đấu', 'Trận', 'Ngày', 'Thời gian'].map(c),
      ['1', '', 'A vs B', '1/4/2026', '20:00'].map(c),
    ];
    expect(parseScheduleDetailed(g, { tabTitle: 'LAVER CUP' }).rows[0].competition).toBe('LAVER CUP');
  });
});
