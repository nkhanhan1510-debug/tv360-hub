import { describe, expect, it } from 'vitest';
import {
  checkCronSecret,
  cleanSecret,
  isAccountError,
  isDue,
  normalizeTeam,
  pickFixture,
  quotaDayEnd,
  resultDays,
  rowFromFixture,
  splitTitle,
  teamSimilarity,
} from '../../../supabase/functions/live-scores/index';
import { parseFixtureId } from './LiveScorePanel';
import { isFootballSport } from './sport';
import { chipInfo, isFinalStatus, isUnfollowed, matchPhase, scoreText } from './status';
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
  it('links English city names to the club name API-Football uses', () => {
    const night = [
      { id: 10, date: '2026-12-19T14:30:00+00:00', home: 'FSV Mainz 05', away: '1. FC Köln' },
      { id: 11, date: '2026-12-19T14:30:00+00:00', home: 'FC Augsburg', away: 'SC Paderborn 07' },
    ];
    expect(pickFixture({ id: 'm', startAt: '2026-12-19T14:30:00.000Z', home: 'Mainz 05', away: 'Cologne' }, night)).toBe(10);
    expect(teamSimilarity('Nuremberg', '1. FC Nürnberg')).toBe(1);
    expect(teamSimilarity('Hertha Berlin', 'Hertha BSC')).toBe(1);
  });
  it('does not take a reserve side for the first team', () => {
    expect(teamSimilarity('Mainz 05', 'Mainz 05 II')).toBe(0);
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
  it('shows a score only for a final result', () => {
    expect(scoreText(row({ statusShort: 'FT', homeGoals: 2, awayGoals: 1 }))).toBe('2 - 1');
    expect(scoreText(row({ statusShort: 'PEN', homeGoals: 1, awayGoals: 1, homePen: 4, awayPen: 3 }))).toBe('1 - 1 (4-3 pen)');
    // a half-time score left by the old version is never shown as the result
    expect(scoreText(row({ statusShort: '2H', homeGoals: 1, awayGoals: 0 }))).toBe('');
    expect(scoreText(row({}))).toBe('');
  });
  it('knows final and unfollowed', () => {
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

describe('two states: Đang diễn ra -> Kết thúc', () => {
  const start = '2026-12-19T17:30:00.000Z';
  const at = (min: number) => Date.parse(start) + min * 60000;
  it('nothing before kick-off, Đang diễn ra for 120 minutes, then Kết thúc', () => {
    expect(chipInfo(start, undefined, at(-5))).toBeNull();
    expect(chipInfo(start, undefined, at(0))).toEqual({ phase: 'playing', label: 'Đang diễn ra', score: '' });
    expect(chipInfo(start, undefined, at(119))?.phase).toBe('playing');
    expect(chipInfo(start, undefined, at(120))).toEqual({ phase: 'ended', label: 'Kết thúc', score: '' });
  });
  it('shows the result once it arrives', () => {
    const r = row({ statusShort: 'FT', homeGoals: 2, awayGoals: 0 });
    expect(chipInfo(start, r, at(125))).toEqual({ phase: 'ended', label: 'Kết thúc', score: '2 - 0' });
    expect(chipInfo(start, row({ statusShort: 'AET', homeGoals: 2, awayGoals: 1 }), at(200))?.label).toBe('Kết thúc (HP)');
  });
  it('keeps Leipzig-Dortmund (1-0 at 16 minutes, stamped FT by 0017) out of the result once 0018 clears it', () => {
    expect(chipInfo(start, row({ statusShort: null, homeGoals: null, awayGoals: null }), at(300))).toEqual({ phase: 'ended', label: 'Kết thúc', score: '' });
  });
  it('handles postponed and turned-off matches', () => {
    expect(matchPhase(start, row({ statusShort: 'PST' }), at(-60))).toBe('calledOff');
    expect(chipInfo(start, row({ statusShort: 'PST' }), at(30))?.label).toBe('Hoãn');
    expect(chipInfo(start, row({ linkMode: 'manual', apiFixtureId: null }), at(30))).toBeNull();
  });
});

describe('when to fetch the result', () => {
  const k = Date.parse('2026-12-19T17:30:00Z');
  const at = (min: number) => k + min * 60000;
  const iso = (min: number) => new Date(at(min)).toISOString();
  it('first check 120 minutes after kick-off, none before', () => {
    expect(isDue(k, undefined, at(119))).toBe(false);
    expect(isDue(k, undefined, at(120))).toBe(true);
  });
  it('waits 15 minutes between checks, at most 3, never after 240 minutes', () => {
    expect(isDue(k, { status_short: null, polled_at: iso(121), attempts: 1 }, at(130))).toBe(false);
    expect(isDue(k, { status_short: null, polled_at: iso(121), attempts: 1 }, at(137))).toBe(true);
    expect(isDue(k, { status_short: null, polled_at: iso(150), attempts: 3 }, at(170))).toBe(false);
    expect(isDue(k, undefined, at(241))).toBe(false);
  });
  it('stops once there is a final status or the score is turned off', () => {
    expect(isDue(k, { status_short: 'FT', polled_at: null }, at(130))).toBe(false);
    expect(isDue(k, { status_short: 'PST', polled_at: null }, at(130))).toBe(false);
    expect(isDue(k, { status_short: null, polled_at: null, link_mode: 'manual', api_fixture_id: null }, at(130))).toBe(false);
  });
  it('asks one day at a time (UTC) and resets the quota at 00:00 UTC', () => {
    expect(resultDays([k, at(60), Date.parse('2026-12-20T00:30:00Z')])).toEqual(['2026-12-19', '2026-12-20']);
    expect(new Date(quotaDayEnd(k)).toISOString()).toBe('2026-12-20T00:00:00.000Z');
  });
  it('tells an account refusal from other errors', () => {
    expect(isAccountError({ access: 'Your account is suspended, check on the dashboard.' })).toBe(true);
    expect(isAccountError({ token: 'Error/Missing application key.' })).toBe(true);
    expect(isAccountError({ plan: 'Free plans do not have access to this season.' })).toBe(false);
  });
});

describe('cron secret check', () => {
  it('trims whitespace, line breaks and wrapping quotes', () => {
    expect(cleanSecret('  abc\n')).toBe('abc');
    expect(cleanSecret('"abc"')).toBe('abc');
    expect(cleanSecret("'abc'")).toBe('abc');
    expect(cleanSecret(undefined)).toBe('');
  });
  it('accepts the header or the body, against CRON_SECRET or PURGE_SECRET', () => {
    expect(checkCronSecret(['abc', ''], ['abc'])).toBe(true);
    expect(checkCronSecret(['', 'abc\r\n'], ['xyz', 'abc'])).toBe(true);
    expect(checkCronSecret(['abc'], ['"abc" '])).toBe(true);
    expect(checkCronSecret(['abd', 'ab'], ['abc'])).toBe(false);
    expect(checkCronSecret(['', ''], ['abc'])).toBe(false);
    expect(checkCronSecret(['abc'], [])).toBe(false);
  });
});
