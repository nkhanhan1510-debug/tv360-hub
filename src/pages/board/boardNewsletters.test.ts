import { describe, expect, it } from 'vitest';
import type { Newsletter, NewsletterTask } from '@/types';
import { weekDays } from '@/lib/time';
import { newsletterCellMap } from './boardNewsletters';

const T = '2026-01-01T00:00:00.000Z';
const nl = (id: string, date: string, time: string, slotIndex = 0): Newsletter => ({ id, date, time, slotIndex, status: 'draft', createdAt: T, updatedAt: T });
const task = (id: string, newsletterId: string, kind: NewsletterTask['kind'], staffId: string | null): NewsletterTask => ({ id, newsletterId, kind, staffId, createdAt: T, updatedAt: T });

describe('newsletterCellMap', () => {
  const days = weekDays('2026-12-14');

  it('puts one item per person and newsletter on its day, roles merged in order', () => {
    const ns = [nl('n1', '2026-12-17', '17:00', 1), nl('n2', '2026-12-17', '07:00', 0)];
    const ts = [task('t1', 'n1', 'voice', 'a'), task('t2', 'n1', 'script', 'a'), task('t3', 'n2', 'edit_h', 'a'), task('t4', 'n1', 'edit_v', 'b'), task('t5', 'n1', 'edit_h', null)];
    const m = newsletterCellMap(ns, ts, days);
    const a = m.get('a|2026-12-17')!;
    expect(a.map((x) => x.newsletter.id)).toEqual(['n2', 'n1']);
    expect(a[1].kinds).toEqual(['script', 'voice']);
    expect(m.get('b|2026-12-17')!.map((x) => x.kinds)).toEqual([['edit_v']]);
    expect([...m.keys()].sort()).toEqual(['a|2026-12-17', 'b|2026-12-17']);
  });

  it('early-morning newsletter goes to the previous duty day; outside the week is left out', () => {
    const ns = [nl('n1', '2026-12-18', '05:30'), nl('n2', '2026-12-14', '05:00'), nl('n3', '2026-12-21', '05:00'), nl('n4', '2026-12-21', '07:00')];
    const ts = ns.map((n, i) => task(`t${i}`, n.id, 'script', 'a'));
    const m = newsletterCellMap(ns, ts, days);
    expect(m.get('a|2026-12-17')!.map((x) => x.newsletter.id)).toEqual(['n1']);
    expect(m.get('a|2026-12-20')!.map((x) => x.newsletter.id)).toEqual(['n3']);
    expect(m.has('a|2026-12-13')).toBe(false);
    expect(m.has('a|2026-12-21')).toBe(false);
  });
});

describe('newsletterCellMap vs workload', () => {
  it('shows exactly the newsletters counted in the member row', async () => {
    const { staffWorkload } = await import('@/lib/conflicts');
    const ns = [nl('n1', '2026-12-14', '05:59'), nl('n2', '2026-12-14', '06:00'), nl('n3', '2026-12-20', '23:00'), nl('n4', '2026-12-21', '05:59'), nl('n5', '2026-12-21', '06:00')];
    const ts = ns.flatMap((n, i) => [task(`s${i}`, n.id, 'script', 'a'), task(`v${i}`, n.id, 'voice', 'a')]);
    const m = newsletterCellMap(ns, ts, weekDays('2026-12-14'));
    const shown = [...m.values()].flat().length;
    const wl = staffWorkload('a', '2026-12-14', [], [], undefined, { newsletters: ns, newsletterTasks: ts });
    expect(shown).toBe(3);
    expect(wl.newsletterShifts).toBe(shown);
  });
});
