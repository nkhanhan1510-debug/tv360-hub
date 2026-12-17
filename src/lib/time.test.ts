import { describe, expect, it } from 'vitest';
import { formatVN, fromLocalInput, isNightMatch, matchEnd, matchInterval, dutyDateStr, matchWeekRange, matchWeekStart, nightLabel, overlaps, weekStart, weekdayVN } from './time';

describe('time helpers', () => {
  it('fromLocalInput converts VN wall-clock to UTC ISO', () => {
    expect(fromLocalInput('2026-09-25', '01:45')).toBe('2026-09-24T18:45:00.000Z');
    expect(fromLocalInput('2026-09-25', '1:45')).toBe('2026-09-24T18:45:00.000Z');
  });

  it('case 7: match 23:00 + 120 min ends 01:00 next day', () => {
    const m = { startAt: fromLocalInput('2026-09-25', '23:00'), durationMin: 120 };
    expect(formatVN(matchEnd(m), 'yyyy-MM-dd HH:mm')).toBe('2026-09-26 01:00');
  });

  it('case 6: changing duration 120 -> 150 recomputes end', () => {
    const base = { startAt: fromLocalInput('2026-09-25', '20:00'), durationMin: 120 };
    expect(formatVN(matchEnd(base), 'HH:mm')).toBe('22:00');
    expect(formatVN(matchEnd({ ...base, durationMin: 150 }), 'HH:mm')).toBe('22:30');
  });

  it('matchInterval includes buffers', () => {
    const iv = matchInterval({ startAt: fromLocalInput('2026-09-25', '20:00'), durationMin: 120, bufferBeforeMin: 30, bufferAfterMin: 15 });
    expect(formatVN(iv.start, 'HH:mm')).toBe('19:30');
    expect(formatVN(iv.end, 'HH:mm')).toBe('22:15');
  });

  it('night labels', () => {
    const iso = fromLocalInput('2026-09-25', '01:45'); // Friday
    expect(weekdayVN(iso)).toBe('T6');
    expect(isNightMatch(iso)).toBe(true);
    expect(nightLabel(iso)).toBe('Đêm T5 → rạng sáng T6');
    expect(nightLabel(fromLocalInput('2026-09-25', '23:00'))).toBeNull();
    expect(nightLabel(fromLocalInput('2026-09-27', '05:59'))).toBe('Đêm T7 → rạng sáng CN');
  });

  it('weekStart returns Monday in VN tz', () => {
    expect(weekStart(fromLocalInput('2026-09-27', '23:00'))).toBe('2026-09-21');
    expect(weekStart(fromLocalInput('2026-09-28', '01:45'))).toBe('2026-09-28');
    expect(weekStart('2026-09-25')).toBe('2026-09-21');
  });

  it('night matches belong to the previous evening shift; Monday-night ones to the previous week', () => {
    const mon0130 = fromLocalInput('2026-12-14', '01:30'); // Đêm CN → rạng sáng T2
    expect(dutyDateStr(mon0130)).toBe('2026-12-13');
    expect(matchWeekStart(mon0130)).toBe('2026-12-07');
    expect(matchWeekStart(fromLocalInput('2026-12-14', '05:59'))).toBe('2026-12-07');
    expect(matchWeekStart(fromLocalInput('2026-12-14', '06:00'))).toBe('2026-12-14');
    // every early-morning match belongs to the previous evening's shift (Đêm T5 → rạng sáng T6 = Thursday)
    expect(dutyDateStr(fromLocalInput('2026-12-18', '03:00'))).toBe('2026-12-17');
    expect(dutyDateStr(fromLocalInput('2026-12-18', '06:00'))).toBe('2026-12-18');
    expect(matchWeekStart(fromLocalInput('2026-12-18', '03:00'))).toBe('2026-12-14');
    expect(matchWeekStart(fromLocalInput('2026-12-20', '23:00'))).toBe('2026-12-14');
    const r = matchWeekRange('2026-12-14');
    expect(formatVN(r.start, 'yyyy-MM-dd HH:mm')).toBe('2026-12-14 06:00');
    expect(formatVN(r.end, 'yyyy-MM-dd HH:mm')).toBe('2026-12-21 06:00');
  });

  it('case 4: touching intervals do not overlap', () => {
    const a = fromLocalInput('2026-09-25', '20:00');
    const b = fromLocalInput('2026-09-25', '22:00');
    const c = fromLocalInput('2026-09-26', '00:00');
    expect(overlaps(a, b, b, c)).toBe(false);
    expect(overlaps(a, c, b, c)).toBe(true);
  });
});
