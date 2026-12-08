import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { fromLocalInput } from '@/lib/time';
import { COLLECTIONS } from '@/types';
import type { Match } from '@/types';
import { syncRows } from './apply';
import { parseSchedule } from './parseSchedule';
import { reconcile } from './reconcile';
import { splitByCutoff } from './runSync';
import { mergeMatches } from './mergeCandidates';
import { SHORT_NAME_MAX } from './shortName';
import { makeSyncKey } from './syncKey';
import type { ParsedScheduleRow, SheetGrid } from './types';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const cell = (text: string) => ({ text, yellow: false });
const grid = (header: string[], row: string[]): SheetGrid => [header.map(cell), row.map(cell)];
const H = ['STT', 'Giải đấu', 'Trận', 'Ngày', 'Thời gian bắt đầu'];

describe('parseSchedule exclusive column', () => {
  it('reads header "Độc quyền" (accent-insensitive)', () => {
    const rows = parseSchedule(grid([...H, 'ĐỘC QUYỀN'], ['1', 'UCL', 'A vs B', '1/3/2026', '19:00', 'Độc quyền']));
    expect(rows[0].exclusive).toBe(true);
    expect(parseSchedule(grid([...H, 'Độc quyền'], ['1', 'UCL', 'A vs B', '1/3/2026', '19:00', '']))[0].exclusive).toBe(false);
  });
  it('reads header-less column right after "Quảng Cáo"', () => {
    const rows = parseSchedule(grid([...H, 'Quảng Cáo', ''], ['1', 'UCL', 'A vs B', '1/3/2026', '19:00', 'Pepsi', 'độc quyền']));
    expect(rows[0].exclusive).toBe(true);
  });
  it('undefined when column absent', () => {
    expect(parseSchedule(grid(H, ['1', 'UCL', 'A vs B', '1/3/2026', '19:00']))[0].exclusive).toBeUndefined();
  });
});

const mkRow = (o: Partial<ParsedScheduleRow> = {}): ParsedScheduleRow => {
  const competition = o.competition ?? 'Giải Dài Hơn Mười Hai Ký Tự Rất Dài';
  const title = o.title ?? 'Alpha vs Beta';
  const date = o.date ?? '2026-03-01';
  return { sheetRow: 5, competition, title, home: 'Alpha', away: 'Beta', date, time: '19:00', startAt: fromLocalInput(date, '19:00'), durationMin: 120, hot: false, meta: {}, syncKey: makeSyncKey(competition, date, title), ...o };
};

function load(matches: Partial<Match>[] = []) {
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
  data.matches = matches;
  data.assignments = [];
  data.contentLinks = [];
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
}

describe('exclusive sync + cutoff', () => {
  beforeEach(() => load());
  it('create sets isExclusive; update only when defined and differs', () => {
    syncRows([mkRow({ exclusive: true })]);
    expect(db.list('matches')[0].isExclusive).toBe(true);
    expect(reconcile(db.list('matches'), db.list('competitions'), [mkRow({ exclusive: undefined })]).updates).toEqual([]);
    expect(reconcile(db.list('matches'), db.list('competitions'), [mkRow({ exclusive: false })]).updates[0].patch).toEqual({ isExclusive: false });
  });
  it('cutoff: old matches not flagged missing; splitByCutoff drops old rows', () => {
    syncRows([mkRow({ title: 'Old vs X', date: '2026-01-05', startAt: fromLocalInput('2026-01-05', '19:00') }), mkRow()]);
    const rows = [mkRow({ title: 'New vs Y', date: '2026-03-02', startAt: fromLocalInput('2026-03-02', '19:00') })];
    const plan = reconcile(db.list('matches'), db.list('competitions'), rows, { cutoff: '2026-02-01' });
    expect(plan.missing).toHaveLength(1);
    const { kept, skippedOld, cutoff } = splitByCutoff([mkRow({ date: '2025-12-01' }), mkRow()], Date.parse('2026-03-10T00:00:00Z'));
    expect(cutoff).toBe('2026-01-01');
    expect(skippedOld).toBe(1);
    expect(kept).toHaveLength(1);
  });
  it('never patches existing competitions; new shortName <= 12', () => {
    syncRows([mkRow()]);
    const c = db.list('competitions').find((x) => x.name.startsWith('Giải Dài'))!;
    expect(c.shortName.length).toBeLessThanOrEqual(SHORT_NAME_MAX);
    db.update('competitions', c.id, { shortName: 'KEEP', logoUrl: 'https://x/y.png' });
    syncRows([mkRow({ title: 'C vs D' }), mkRow({ exclusive: true })]);
    const after = db.get('competitions', c.id)!;
    expect(after.shortName).toBe('KEEP');
    expect(after.logoUrl).toBe('https://x/y.png');
  });
});

describe('mergeMatches with seq links', () => {
  it('keeps same slot different seq; conflicts on slot+seq', () => {
    load([
      { id: 'old', competitionId: 'c', title: 'A', startAt: '2026-03-01T00:00:00.000Z' },
      { id: 'new', competitionId: 'c', title: 'A', startAt: '2026-03-01T00:00:00.000Z' },
    ]);
    useDbStore.setState((s) => ({
      data: {
        ...s.data,
        contentLinks: [
          { id: 'l1', ownerType: 'match', ownerId: 'old', slot: 'clip', seq: 1, url: 'u1', platform: 'other' },
          { id: 'l2', ownerType: 'match', ownerId: 'old', slot: 'clip', seq: 2, url: 'u2', platform: 'other' },
          { id: 'l3', ownerType: 'match', ownerId: 'new', slot: 'clip', url: 'u3', platform: 'other' },
        ],
      } as never,
    }));
    const r = mergeMatches('old', 'new');
    expect(r.movedLinks).toBe(1);
    expect(r.linkConflicts).toEqual(['clip']);
    expect(db.get('contentLinks', 'l2')?.ownerId).toBe('new');
  });
});
