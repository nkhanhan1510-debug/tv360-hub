// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, loadAll } from '@/data/store';
import { clearLocalStorage } from '@/data/localAdapter';
import { ensureHighlightRoles } from '@/data/ensureHighlightRoles';
import { sortHotFirstWithinDay } from '@/features/highlights';
import type { Match, Staff } from '@/types';
import { applyFilters, type MatchFilters } from '../lib/filters';
import { EMPTY_META } from '../lib/useMatchData';
import { buildSheetRows, type SheetLookups } from '../lib/pure';
import { MatchTableView } from './views';

afterEach(cleanup);

const NOW = new Date('2026-03-01T00:00:00Z').getTime();
let comp: ReturnType<typeof db.insert<'competitions'>>;
let staff: Staff;

function mk(title: string, startAt: string, extra: Partial<Match> = {}): Match {
  return db.insert('matches', {
    competitionId: comp.id, title, startAt, durationMin: 120, bufferBeforeMin: 0, bufferAfterMin: 0,
    channelIds: [], platformIds: [], requiredStaff: 1, priority: 'normal', status: 'scheduled', source: 'sheet', ...extra,
  } as never);
}

function lookups(): SheetLookups {
  return {
    competitions: new Map([[comp.id, comp]]), seasons: new Map(), stages: new Map(), channels: new Map(),
    staff: new Map([[staff.id, staff]]), staffByMatch: new Map(),
  };
}

function renderTable(matches: Match[], canAssign = true) {
  const meta = new Map(matches.map((m) => [m.id, { ...EMPTY_META, assignments: db.list('assignments').filter((a) => a.matchId === m.id) }]));
  return render(
    <MemoryRouter>
      <MatchTableView
        matches={matches} meta={meta} lookups={lookups()} onOpen={() => {}} selected={new Set()}
        onToggle={() => {}} onToggleAll={() => {}} canEdit={false} onQuickEdit={() => {}} canAssign={canAssign} now={NOW}
      />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  clearLocalStorage();
  await loadAll();
  ensureHighlightRoles();
  comp = db.insert('competitions', { sportId: 's', name: 'Bundesliga', shortName: 'BL', primaryColor: '#E30613', defaultChannelIds: [], defaultPlatformIds: [], licenseStatus: 'licensed', sortOrder: 0, isActive: true } as never);
  staff = db.insert('staff', { fullName: 'Trung Anh', displayName: 'Trung Anh', color: '#000', systemRole: 'producer', maxMatchesPerWeek: 20, status: 'active', preferredCompetitionIds: [] } as never);
});

describe('highlights list UI', () => {
  it('HOT row has yellow styling and HOT badge; normal row has neither', () => {
    const hot = mk('Hot match', '2026-03-02T10:00:00Z', { sheetHot: true });
    const normal = mk('Normal match', '2026-03-02T12:00:00Z');
    renderTable([hot, normal]);
    expect(screen.getAllByText('🔥 HOT')).toHaveLength(1);
    const rows = screen.getAllByRole('row');
    const hotRow = rows.find((r) => within(r).queryByText('Hot match'))!;
    const normalRow = rows.find((r) => within(r).queryByText('Normal match'))!;
    expect(hotRow.className).toContain('border-yellow-400');
    expect(hotRow.className).toContain('bg-yellow-50');
    expect(hotRow.className).toContain('dark:bg-yellow-400/10');
    expect(normalRow.className).not.toContain('bg-yellow-50');
  });

  it('shows red missing-role warning on HOT match only', () => {
    const hot = mk('Hot match', '2026-03-02T10:00:00Z', { sheetHot: true });
    const normal = mk('Normal match', '2026-03-02T12:00:00Z');
    renderTable([hot, normal]);
    expect(screen.getAllByText(/Thiếu người phụ trách chính/)).toHaveLength(1);
  });

  it('selecting a staff in a role dropdown creates an assignment', () => {
    const m = mk('Hot match', '2026-03-02T10:00:00Z', { sheetHot: true });
    renderTable([m]);
    const select = screen.getByLabelText('Phụ trách chính - Hot match') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: staff.id } });
    const cut = db.list('assignmentRoles').find((r) => r.code === 'main')!;
    const created = db.list('assignments').filter((a) => a.matchId === m.id && a.roleId === cut.id);
    expect(created).toHaveLength(1);
    expect(created[0].staffId).toBe(staff.id);
  });

  it('table has no Trạng thái / Highlight columns and exactly the 2 role columns', () => {
    renderTable([mk('Normal match', '2026-03-02T12:00:00Z')]);
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).not.toContain('Trạng thái');
    expect(heads).not.toContain('Highlight');
    expect(heads.slice(-4)).toEqual(['Kênh', 'Quảng cáo', 'Phụ trách chính', 'Hỗ trợ']);
  });

  it('badges: "Chưa phân công" without main; empty Hỗ trợ shows "—"; no "Thiếu N vai trò"', () => {
    const m = mk('Normal match', '2026-03-02T12:00:00Z');
    renderTable([m], false);
    expect(screen.getByText('Chưa phân công')).toBeTruthy();
    expect(screen.queryByText(/Thiếu \d+ vai trò/)).toBeNull();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('with a main assignee there is no warning badge and empty support is "—"', () => {
    const m = mk('Normal match', '2026-03-02T12:00:00Z');
    const main = db.list('assignmentRoles').find((r) => r.code === 'main')!;
    db.insert('assignments', { matchId: m.id, staffId: staff.id, roleId: main.id, status: 'published', hasConflict: false } as never);
    renderTable([m], false);
    expect(screen.queryByText('Chưa phân công')).toBeNull();
    expect(screen.queryByText('Thiếu')).toBeNull();
  });

  it('viewers get read-only cells (no dropdown)', () => {
    const m = mk('Hot match', '2026-03-02T10:00:00Z', { sheetHot: true });
    renderTable([m], false);
    expect(screen.queryByLabelText('Phụ trách chính - Hot match')).toBeNull();
  });

  it('sorts HOT first within a day', () => {
    const a = mk('A', '2026-03-02T10:00:00Z');
    const b = mk('B', '2026-03-02T12:00:00Z', { priorityOverride: 'big' });
    expect(sortHotFirstWithinDay([a, b]).map((m) => m.title)).toEqual(['B', 'A']);
    const filters = { view: 'table', scope: { kind: 'all' }, q: '', sport: [], competition: [], stage: [], channel: [], staff: [], status: [], flags: [], hotOnly: false, showMissing: false, exclOnly: false, adsOnly: false, brand: [] } as MatchFilters;
    const deps = { meta: new Map(), competitions: new Map(), stages: new Map(), channelNames: new Map(), staffNames: new Map() };
    expect(applyFilters([a, b], filters, deps).map((m) => m.title)).toEqual(['B', 'A']);
  });

  it('hotOnly filter keeps only HOT; sheetMissingAt hidden unless showMissing', () => {
    const a = mk('A', '2026-03-02T10:00:00Z');
    const b = mk('B', '2026-03-02T12:00:00Z', { sheetHot: true });
    const c = mk('C', '2026-03-02T13:00:00Z', { sheetHot: true, sheetMissingAt: '2026-03-01T00:00:00Z' });
    const base = { view: 'table', scope: { kind: 'all' }, q: '', sport: [], competition: [], stage: [], channel: [], staff: [], status: [], flags: [], hotOnly: false, showMissing: false, exclOnly: false, adsOnly: false, brand: [] } as MatchFilters;
    const deps = { meta: new Map(), competitions: new Map(), stages: new Map(), channelNames: new Map(), staffNames: new Map() };
    expect(applyFilters([a, b, c], { ...base, hotOnly: true }, deps).map((m) => m.title)).toEqual(['B']);
    expect(applyFilters([a, b, c], base, deps).map((m) => m.title)).toEqual(['B', 'A']);
    expect(applyFilters([a, b, c], { ...base, showMissing: true }, deps).map((m) => m.title)).toEqual(['B', 'C', 'A']);
  });
});

describe('ad filters + sheet rows', () => {
  const base = { view: 'table', scope: { kind: 'all' }, q: '', sport: [], competition: [], stage: [], channel: [], staff: [], status: [], flags: [], hotOnly: false, showMissing: false, exclOnly: false, adsOnly: false, brand: [] } as MatchFilters;
  const deps = { meta: new Map(), competitions: new Map(), stages: new Map(), channelNames: new Map(), staffNames: new Map(), adBrandIdsByMatch: new Map([['A', ['b1']], ['B', ['b2']]]) };
  const plain = (id: string, startAt: string, extra: object = {}) => ({ id, title: id, startAt, competitionId: 'c', channelIds: [], status: 'scheduled', requiredStaff: 1, ...extra }) as unknown as Match;
  const ms = [plain('A', '2026-03-02T10:00:00Z', { isExclusive: true }), plain('B', '2026-03-02T11:00:00Z'), plain('C', '2026-03-02T12:00:00Z')];
  it('filters exclusive, has-ads and brand', () => {
    expect(applyFilters(ms, { ...base, exclOnly: true }, deps).map((m) => m.id)).toEqual(['A']);
    expect(applyFilters(ms, { ...base, adsOnly: true }, deps).map((m) => m.id).sort()).toEqual(['A', 'B']);
    expect(applyFilters(ms, { ...base, brand: ['b2'] }, deps).map((m) => m.id)).toEqual(['B']);
  });
  it('adds Độc quyền and Quảng cáo columns', () => {
    const lk = { competitions: new Map(), seasons: new Map(), stages: new Map(), channels: new Map(), staff: new Map(), staffByMatch: new Map(), adBrandsByMatch: new Map([['A', [{ name: 'X' }, { name: 'Y' }]]]) } as unknown as Parameters<typeof buildSheetRows>[1];
    const rows = buildSheetRows(ms.slice(0, 2), lk);
    expect(rows[0]['Độc quyền']).toBe('Có');
    expect(rows[0]['Quảng cáo']).toBe('X, Y');
    expect(rows[1]['Độc quyền']).toBe('');
  });
});
