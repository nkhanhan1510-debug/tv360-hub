import { describe, expect, it } from 'vitest';
import {
  checkCronSecret,
  cleanSecret,
  finalChecksNeeded,
  finishedStatus,
  normalizeTeam,
  pickFixture,
  planIntervalSec,
  quotaDayEnd,
  remainingLiveMs,
  rowFromFixture,
  splitTitle,
  teamSimilarity,
} from '../../../supabase/functions/live-scores/index';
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
  it('formats score and minute', () => {
    expect(scoreText(row({ homeGoals: 2, awayGoals: 1 }))).toBe('2 - 1');
    expect(scoreText(row({ homeGoals: 1, awayGoals: 1, homePen: 4, awayPen: 3 }))).toBe('1 - 1 (4-3 pen)');
    expect(scoreText(row({}))).toBe('');
    expect(minuteText(row({ statusShort: '2H', elapsed: 67 }))).toBe("67'");
    expect(minuteText(row({ statusShort: '1H', elapsed: 45, extraTime: 2 }))).toBe("45+2'");
    expect(minuteText(row({ statusShort: 'HT' }))).toBe('HT');
    expect(minuteText(row({ statusShort: 'FT' }))).toBe('Hết giờ');
    expect(minuteText(row({ statusShort: 'PEN' }))).toBe('Hết giờ (PEN)');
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

describe('request budget', () => {
  // times in Vietnam (UTC+7); the free quota resets at 00:00 UTC = 07:00 VN
  const vn = (iso: string) => Date.parse(`${iso}+07:00`);
  const MIN = 60000;

  it('resets at 00:00 UTC', () => {
    expect(new Date(quotaDayEnd(vn('2026-12-19T21:30:00'))).toISOString()).toBe('2026-12-20T00:00:00.000Z');
  });

  it('counts overlapping matches once and stops at the reset', () => {
    const k = [vn('2026-12-19T21:30:00'), vn('2026-12-19T21:30:00'), vn('2026-12-20T00:30:00')];
    expect(remainingLiveMs(vn('2026-12-19T21:30:00'), k) / MIN).toBe(230);
    expect(remainingLiveMs(vn('2026-12-19T22:30:00'), k) / MIN).toBe(170);
    // a match after 07:00 VN belongs to the next quota day
    expect(remainingLiveMs(vn('2026-12-20T06:00:00'), [vn('2026-12-20T06:00:00')]) / MIN).toBe(60);
  });

  it('keeps one final check per kick-off time', () => {
    const k = [vn('2026-12-18T03:00:00'), vn('2026-12-18T03:00:00'), vn('2026-12-18T00:45:00')];
    expect(finalChecksNeeded(vn('2026-12-18T00:45:00'), k)).toBe(2);
    expect(finalChecksNeeded(vn('2026-12-18T03:30:00'), k)).toBe(1);
  });

  it('calls every minute on a quiet night and slows down on a busy day', () => {
    const quiet = [vn('2026-12-18T03:00:00')];
    expect(planIntervalSec({ nowMs: vn('2026-12-18T03:00:00'), kickoffsMs: quiet, callsLeft: 95 })).toBe(74);
    // 850 live minutes, 10 kick-off times
    const busy = ['14:45', '15:30', '17:00', '17:30', '19:15', '19:30', '20:45', '21:30', '23:00'].map((t) => vn(`2026-11-04T${t}:00`));
    busy.push(vn('2026-11-05T01:15:00'));
    const sec = planIntervalSec({ nowMs: vn('2026-11-04T14:45:00'), kickoffsMs: busy, callsLeft: 95 });
    expect(sec).toBeGreaterThan(8 * 60);
    expect(sec).toBeLessThan(12 * 60);
  });

  it('leaves only final checks when the budget is gone', () => {
    const k = [vn('2026-12-18T03:00:00')];
    expect(planIntervalSec({ nowMs: vn('2026-12-18T03:10:00'), kickoffsMs: k, callsLeft: 1 })).toBe(Infinity);
    expect(planIntervalSec({ nowMs: vn('2026-12-18T03:10:00'), kickoffsMs: k, callsLeft: 10, minSec: 120 })).toBe(Math.ceil((105 * 60) / 9));
  });
});

describe('finishing a match that left the live list', () => {
  const k = Date.parse('2026-12-17T20:00:00Z');
  const at = (min: number) => k + min * 60000;
  it('marks it finished when last seen at 90+ (last night: 2H 90+3)', () => {
    expect(finishedStatus({ status: '2H', elapsed: 90 }, k, at(114))).toBe('FT');
  });
  it('waits when it was last seen earlier in the match, until 110 minutes after kick-off', () => {
    expect(finishedStatus({ status: '2H', elapsed: 70 }, k, at(85))).toBeNull();
    expect(finishedStatus({ status: 'HT', elapsed: 45 }, k, at(60))).toBeNull();
    expect(finishedStatus({ status: '2H', elapsed: 80 }, k, at(110))).toBe('FT');
  });
  it('keeps extra time and penalties apart', () => {
    expect(finishedStatus({ status: 'ET', elapsed: 120 }, k, at(140))).toBe('AET');
    expect(finishedStatus({ status: 'P', elapsed: 120 }, k, at(150))).toBe('PEN');
  });
  it('leaves rows that were never seen live', () => {
    expect(finishedStatus({ status: null, elapsed: null }, k, at(200))).toBeNull();
    expect(finishedStatus({ status: 'FT', elapsed: 90 }, k, at(200))).toBeNull();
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
