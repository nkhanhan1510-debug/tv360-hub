import { describe, expect, it } from 'vitest';
import type { Match, Stage } from '@/types';
import { parseTabs } from '@/features/scheduleSync/sheetTabs';
import { reconcile } from '@/features/scheduleSync/reconcile';
import { applyFilters, type FilterDeps, type MatchFilters } from './filters';
import { buildICS, buildSheetRows, SHEET_COLUMNS, sheetStageName, stageNameOf, type SheetLookups } from './pure';

const m = (id: string, extra: Partial<Match> = {}): Match =>
  ({
    id, competitionId: 'c1', title: `${id} vs X`, startAt: '2027-01-09T14:30:00.000Z', durationMin: 120, bufferBeforeMin: 0, bufferAfterMin: 0,
    channelIds: [], platformIds: [], requiredStaff: 1, priority: 'normal', status: 'scheduled', source: 'sheet', createdAt: '', updatedAt: '', ...extra,
  }) as Match;

const stages = new Map<string, Stage>([['s1', { id: 's1', name: 'Bảng B', seasonId: 'x', kind: 'group', sortOrder: 0 } as Stage]]);
const lk = { competitions: new Map([['c1', { name: 'Bundesliga', shortName: 'BL' }]]), seasons: new Map(), stages, channels: new Map(), staff: new Map(), staffByMatch: new Map() } as unknown as SheetLookups;

const grid = (rows: string[][]) => rows.map((r) => r.map((text) => ({ text, yellow: false })));
const tab = (title: string, header: string, value: string) => ({
  title,
  grid: grid([
    ['STT', 'Giải đấu', header, 'Trận', 'Ngày', 'Thứ', 'Thời gian '],
    ['', title, value, 'A vs B', '9/1/2027', 'Thứ 7', '21:30'],
  ]),
});

describe('Vòng/Bảng from the Sheet', () => {
  it('reads the column whatever the tab calls it', () => {
    const { rows } = parseTabs([
      tab('BUNDESLIGA', 'Vòng/Bảng', '15'),
      tab('C1-C2-C3', 'Vòng', '6'),
      tab('NATIONS LEAGUE', 'Bảng', 'A2'),
      tab('AFC', 'Vòng/Bảng ', 'League Stage'),
      tab('TRỐNG', 'Vòng', ''),
    ]);
    expect(rows.map((r) => sheetStageName({ sheetMeta: r.meta }))).toEqual(['15', '6', 'A2', 'League Stage', '']);
  });

  it('matches synced before keep working, and a sync never writes stageId', () => {
    const { rows } = parseTabs([tab('BUNDESLIGA', 'Vòng/Bảng', '15')]);
    const old = m('a', { syncKey: rows[0].syncKey, stageId: 's1', sheetMeta: {} });
    const plan = reconcile([old], [], rows);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].patch).not.toHaveProperty('stageId');
    expect(plan.updates[0].patch.sheetMeta?.['Vòng/Bảng']).toBe('15');
  });

  it('a group picked on the web wins over the Sheet', () => {
    expect(stageNameOf(m('a', { stageId: 's1', sheetMeta: { 'Vòng/Bảng': '15' } }), stages)).toBe('Bảng B');
    expect(stageNameOf(m('a', { stageId: 'deleted', sheetMeta: { 'Vòng/Bảng': '15' } }), stages)).toBe('15');
    expect(stageNameOf(m('a', { sheetMeta: { 'Vòng/Bảng': '15' } }), stages)).toBe('15');
    expect(stageNameOf(m('a'), stages)).toBe('');
  });

  it('is used by the exports', () => {
    const ms = [m('a', { sheetMeta: { 'Vòng/Bảng': '15' } })];
    expect(SHEET_COLUMNS).toContain('Vòng/Bảng');
    expect(buildSheetRows(ms, lk)[0]['Vòng/Bảng']).toBe('15');
    expect(buildICS(ms, lk)).toContain('Vòng/Bảng: 15');
  });

  it('filters by Sheet text and by stage id', () => {
    const base = { view: 'table', scope: { kind: 'all' }, q: '', sport: [], competition: [], stage: [], channel: [], staff: [], status: [], flags: [], hotOnly: false, showMissing: false, exclOnly: false, adsOnly: false, brand: [] } as unknown as MatchFilters;
    const deps = { meta: new Map(), competitions: new Map(), stages, channelNames: new Map(), staffNames: new Map() } as FilterDeps;
    const ms = [m('a', { sheetMeta: { 'Vòng/Bảng': '15' } }), m('b', { sheetMeta: { Vòng: '1' } }), m('c', { stageId: 's1' }), m('d')];
    const ids = (stage: string[]) => applyFilters(ms, { ...base, stage }, deps).map((x) => x.id);
    expect(ids(['15'])).toEqual(['a']);
    expect(ids(['1'])).toEqual(['b']);
    expect(ids(['s1'])).toEqual(['c']);
    expect(ids([])).toHaveLength(4);
  });
});
