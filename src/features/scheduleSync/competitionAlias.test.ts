import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { db, useDbStore } from '@/data/store';
import { COLLECTIONS } from '@/types';
import { syncRows } from './apply';
import { normCompetition, pendingNewNames, resolveCompetition, seenNamesFromRows } from './competitionAlias';
import { previewScheduleSync, useSyncStatus } from './runSync';
import { makeSyncKey } from './syncKey';
import { writeSyncSettings } from './syncState';
import type { ParsedScheduleRow } from './types';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const mk = (competition: string, title = 'A vs B', hot = false): ParsedScheduleRow => ({
  sheetRow: 5,
  competition,
  title,
  home: 'A',
  away: 'B',
  date: '2026-03-01',
  time: '19:00',
  startAt: '2026-03-01T12:00:00.000Z',
  durationMin: 120,
  hot,
  meta: { __sheet: 'T' },
  syncKey: makeSyncKey(competition, '2026-03-01', title),
});

function load() {
  mem.clear();
  const s = buildSeed();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, (s as Record<string, unknown[]>)[c] ?? []]));
  data.matches = [];
  data.assignments = [];
  useDbStore.setState({ data: data as never, ready: true, actorId: s.staff![0].id });
  useSyncStatus.setState({ running: false, preview: null, error: null });
}

describe('normCompetition', () => {
  it('merges case/accents/whitespace/punctuation variants', () => {
    expect(normCompetition('Giao hữu quốc tế 2026')).toBe(normCompetition('  Giao Hữu  Quốc Tế 2026 '));
    expect(normCompetition("AFC Women's Champions-League")).toBe(normCompetition('afc womens champions league'));
  });
  it('does not merge different seasons', () => expect(normCompetition('Bundesliga')).not.toBe(normCompetition('Bundesliga 2025/26')));
  it('syncKey uses the normalized raw name', () => {
    expect(makeSyncKey('BUNDESLIGA', '2026-03-01', 'A vs B')).toBe(makeSyncKey(' Bundesliga ', '2026-03-01', 'a vs b'));
  });
});

describe('alias resolution + apply', () => {
  beforeEach(load);

  it('alias map wins, then same normalized name, else auto-create', () => {
    const target = db.insert('competitions', {
      sportId: db.list('sports')[0].id,
      name: 'Giải Test Z',
      shortName: 'BL',
      primaryColor: '#000',
      defaultChannelIds: [],
      defaultPlatformIds: [],
      licenseStatus: 'active',
      sortOrder: 0,
      isActive: true,
    });
    writeSyncSettings({ competitionAliases: { [normCompetition('Giải Test Z 2025/26')]: target.id } });
    const before = db.list('competitions').length;
    syncRows([mk('Giải Test Z 2025/26', 'X vs Y'), mk('GIẢI TEST Z 2025-26', 'P vs Q')]);
    const ms = db.list('matches').filter((m) => m.source === 'sheet');
    expect(ms).toHaveLength(2);
    expect(ms.every((m) => m.competitionId === target.id)).toBe(true);
    expect(db.list('competitions')).toHaveLength(before);
    syncRows([mk('Giải Lạ Hoắc')]);
    expect(db.list('competitions')).toHaveLength(before + 1);
  });

  it('pendingNewNames / seenNamesFromRows', () => {
    const seen = seenNamesFromRows([mk('Giải X'), mk('giải x', 'C vs D'), mk('Giải Y')]);
    expect(seen.map((s) => [s.name, s.count])).toEqual([
      ['Giải X', 2],
      ['Giải Y', 1],
    ]);
    const comps = db.list('competitions');
    expect(pendingNewNames(seen, {}, comps)).toHaveLength(2);
    const c = comps[0];
    const aliases = { [normCompetition('Giải X')]: c.id };
    expect(resolveCompetition('Giải X', aliases, comps)?.id).toBe(c.id);
    expect(pendingNewNames(seen, aliases, comps)).toHaveLength(1);
  });
});

describe('previewScheduleSync (dry run)', () => {
  beforeEach(load);
  it('returns counts and new competitions without writing matches/competitions', async () => {
    const d = new Date();
    const csv = `STT,Giải đấu,Trận,Ngày,Thời gian\n1,Giải Hoàn Toàn Mới,A vs B,${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()},19:00\n`;
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, text: async () => csv });
    const matchesBefore = db.list('matches').length;
    const compsBefore = db.list('competitions').length;
    const p = await previewScheduleSync({ config: { sheetId: 'S' }, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(p).toMatchObject({ created: 1, updated: 0, missing: 0, hot: 0, newCompetitions: ['Giải Hoàn Toàn Mới'] });
    expect(db.list('matches')).toHaveLength(matchesBefore);
    expect(db.list('competitions')).toHaveLength(compsBefore);
    expect(db.settings().scheduleSync?.lastSeenCompetitionNames?.[0]).toMatchObject({ name: 'Giải Hoàn Toàn Mới', count: 1 });
  });
});
