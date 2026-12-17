import { describe, expect, it } from 'vitest';
import { normalizeTeam, pickFixture, rowFromFixture, splitTitle, teamSimilarity } from '../../../supabase/functions/live-scores/index';
import { isFootballSport, parseFixtureId } from './LiveScorePanel';
import { isFinalStatus, isLiveStatus, isUnfollowed, minuteText, scoreText } from './status';
import type { MatchLiveScore } from '@/types';

const row = (p: Partial<MatchLiveScore>): MatchLiveScore =>
  ({ id: 'r', matchId: 'm', linkMode: 'auto', createdAt: '', updatedAt: '', ...p }) as MatchLiveScore;

describe('team names', () => {
  it('normalises accents, club suffixes and Vietnamese country names', () => {
    expect(normalizeTeam('Việt Nam')).toBe('vietnam');
    expect(normalizeTeam('Thái Lan')).toBe('thailand');
    expect(normalizeTeam('Ajax FC')).toBe('ajax');
    expect(normalizeTeam('Bayern Munich')).toBe('bayern munchen');
    expect(normalizeTeam('Man Utd')).toBe('manchester united');
  });
  it('scores similar names high and different names low', () => {
    expect(teamSimilarity('Borussia Dortmund', 'Dortmund')).toBe(1);
    expect(teamSimilarity('RB Leipzig', 'Leipzig')).toBe(1);
    expect(teamSimilarity('Getafe', 'Getafe CF')).toBe(1);
    expect(teamSimilarity('Bayern München', 'Bayern Munich')).toBe(1);
    expect(teamSimilarity('Atletico Madrid', 'Real Madrid')).toBeLessThan(0.6);
    expect(teamSimilarity('Vietnam U23', 'Vietnam')).toBe(0);
    expect(teamSimilarity('Việt Nam U23', 'Vietnam U23')).toBe(1);
  });
  it('splits titles', () => {
    expect(splitTitle('Ajax vs Getafe')).toEqual(['Ajax', 'Getafe']);
    expect(splitTitle('Leipzig - Dortmund')).toEqual(['Leipzig', 'Dortmund']);
    expect(splitTitle('F1 Abu Dhabi')).toBeNull();
  });
});

describe('pickFixture', () => {
  const fixtures = [
    { id: 1, date: '2026-12-19T19:30:00+00:00', home: 'RB Leipzig', away: 'Borussia Dortmund' },
    { id: 2, date: '2026-12-19T19:30:00+00:00', home: 'Bayern München', away: 'Werder Bremen' },
    { id: 3, date: '2026-12-20T19:30:00+00:00', home: 'RB Leipzig', away: 'Borussia Dortmund' },
  ];
  it('links by names and kick-off time', () => {
    expect(pickFixture({ id: 'a', startAt: '2026-12-19T19:30:00.000Z', home: 'Leipzig', away: 'Dortmund' }, fixtures)).toBe(1);
    expect(pickFixture({ id: 'b', startAt: '2026-12-19T19:40:00.000Z', home: 'Bayern Munich', away: 'Bremen' }, fixtures)).toBe(2);
  });
  it('accepts home/away swapped, refuses far kick-off or taken fixtures', () => {
    expect(pickFixture({ id: 'a', startAt: '2026-12-19T19:30:00.000Z', home: 'Dortmund', away: 'Leipzig' }, fixtures)).toBe(1);
    expect(pickFixture({ id: 'a', startAt: '2026-12-19T22:30:00.000Z', home: 'Leipzig', away: 'Dortmund' }, fixtures)).toBeNull();
    expect(pickFixture({ id: 'a', startAt: '2026-12-19T19:30:00.000Z', home: 'Leipzig', away: 'Dortmund' }, fixtures, new Set([1]))).toBeNull();
  });
  it('refuses when only one team matches', () => {
    expect(pickFixture({ id: 'a', startAt: '2026-12-19T19:30:00.000Z', home: 'Leipzig', away: 'Ajax' }, fixtures)).toBeNull();
  });
});

describe('rowFromFixture', () => {
  it('maps the API response', () => {
    const r = rowFromFixture({
      fixture: { id: 9, date: '', status: { short: '2H', elapsed: 67, extra: null } },
      teams: { home: { name: 'A' }, away: { name: 'B' } },
      goals: { home: 2, away: 1 },
      score: { penalty: { home: null, away: null } },
    });
    expect(r).toMatchObject({ api_fixture_id: 9, status_short: '2H', elapsed: 67, home_goals: 2, away_goals: 1, home_name: 'A' });
  });
});

describe('status helpers', () => {
  it('formats score and minute', () => {
    expect(scoreText(row({ homeGoals: 2, awayGoals: 1 }))).toBe('2 - 1');
    expect(scoreText(row({ homeGoals: 1, awayGoals: 1, homePen: 4, awayPen: 3 }))).toBe('1 - 1 (4-3 pen)');
    expect(scoreText(row({}))).toBe('');
    expect(minuteText(row({ statusShort: '2H', elapsed: 67 }))).toBe("67'");
    expect(minuteText(row({ statusShort: '1H', elapsed: 45, extraTime: 2 }))).toBe("45+2'");
    expect(minuteText(row({ statusShort: 'HT' }))).toBe('HT');
    expect(minuteText(row({ statusShort: 'FT' }))).toBe('KT');
  });
  it('knows live, final and unfollowed', () => {
    expect(isLiveStatus('HT')).toBe(true);
    expect(isLiveStatus('FT')).toBe(false);
    expect(isFinalStatus('PEN')).toBe(true);
    expect(isFinalStatus('PST')).toBe(false);
    expect(isUnfollowed(row({ linkMode: 'manual', apiFixtureId: null }))).toBe(true);
    expect(isUnfollowed(row({ linkMode: 'manual', apiFixtureId: 5 }))).toBe(false);
  });
  it('parses a fixture id and detects football', () => {
    expect(parseFixtureId('1234567')).toBe(1234567);
    expect(parseFixtureId('https://example.com/fixture/1234567/')).toBe(1234567);
    expect(parseFixtureId('abc')).toBeNull();
    expect(isFootballSport('Bóng đá')).toBe(true);
    expect(isFootballSport('Formula 1')).toBe(false);
  });
});
