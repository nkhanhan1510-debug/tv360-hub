import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, useDbStore } from '@/data/store';
import { checkStaffSlot } from '@/lib/conflicts';
import { fromLocalInput } from '@/lib/time';
import { COLLECTIONS, type BusySlot, type ContentLink, type Newsletter, type NewsletterClip, type NewsletterTask } from '@/types';
import { clipsMissingLinks, ensureDay, isReadyToPublish, newsletterInterval, newsletterProgress, nextDay, prevDay, todayVN } from './index';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const resetDb = () => {
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, []]));
  useDbStore.setState({ data: data as never, ready: true, actorId: null });
};

describe('ensureDay', () => {
  beforeEach(() => {
    mem.clear();
    resetDb();
  });

  it('creates one newsletter per default slot with 4 tasks each', () => {
    const res = ensureDay('2026-03-02');
    expect(res.map((n) => [n.slotIndex, n.time, n.status])).toEqual([
      [0, '07:00', 'draft'],
      [1, '17:00', 'draft'],
    ]);
    const tasks = db.list('newsletterTasks');
    expect(tasks).toHaveLength(8);
    for (const n of res)
      expect(tasks.filter((t) => t.newsletterId === n.id).map((t) => t.kind).sort()).toEqual(['edit_h', 'edit_v', 'script', 'voice']);
    expect(tasks.every((t) => t.staffId === null)).toBe(true);
  });

  it('is idempotent', () => {
    ensureDay('2026-03-02');
    ensureDay('2026-03-02');
    expect(db.list('newsletters')).toHaveLength(2);
    expect(db.list('newsletterTasks')).toHaveLength(8);
  });

  it('changing defaultSlots does not touch existing days', () => {
    const first = ensureDay('2026-03-02');
    db.updateSettings({ newsletter: { defaultSlots: ['08:00'], durationMin: 30 } });
    const again = ensureDay('2026-03-02');
    expect(again.map((n) => n.id)).toEqual(first.map((n) => n.id));
    expect(db.list('newsletters').map((n) => n.time).sort()).toEqual(['07:00', '17:00']);
    expect(ensureDay('2026-03-03').map((n) => n.time)).toEqual(['08:00']);
  });

  it('does not recreate tasks of an existing newsletter', () => {
    const [n] = ensureDay('2026-03-02');
    const t = db.list('newsletterTasks').find((x) => x.newsletterId === n.id && x.kind === 'voice')!;
    db.remove('newsletterTasks', t.id);
    ensureDay('2026-03-02');
    expect(db.list('newsletterTasks')).toHaveLength(7);
  });

  it('fills only missing slots', () => {
    const [a] = ensureDay('2026-03-02');
    db.remove('newsletters', a.id);
    expect(ensureDay('2026-03-02')).toHaveLength(2);
    expect(db.list('newsletters')).toHaveLength(2);
  });
});

describe('dayNav (VN timezone)', () => {
  it('prev/next cross month boundary', () => {
    expect(prevDay('2026-03-01')).toBe('2026-02-28');
    expect(nextDay('2026-02-28')).toBe('2026-03-01');
  });
  it('todayVN rolls over at 17:00Z (midnight VN)', () => {
    expect(todayVN(new Date('2026-03-01T16:59:00Z'))).toBe('2026-03-01');
    expect(todayVN(new Date('2026-03-01T17:00:00Z'))).toBe('2026-03-02');
  });
});

const NID = 'n1';
const task = (kind: NewsletterTask['kind'], done: boolean, nid = NID): NewsletterTask =>
  ({ id: `${nid}${kind}`, newsletterId: nid, kind, staffId: null, doneAt: done ? '2026-03-01T00:00:00Z' : null }) as NewsletterTask;
const link = (o: Partial<ContentLink>): ContentLink =>
  ({ id: 'l', ownerType: 'newsletter', ownerId: NID, slot: 'youtube', url: 'https://youtu.be/x', platform: 'youtube', ...o }) as ContentLink;

describe('progress', () => {
  it('computes % of done tasks of that newsletter only', () => {
    const ts = [task('script', true), task('voice', true), task('edit_h', false), task('edit_v', false), task('script', true, 'other')];
    expect(newsletterProgress(NID, ts)).toEqual({ done: 2, total: 4, pct: 50 });
  });
  it('0 tasks gives 0%', () => expect(newsletterProgress(NID, [])).toEqual({ done: 0, total: 0, pct: 0 }));
  it('clipsMissingLinks lists clips without a non-empty clip link', () => {
    const clips = [{ id: 'c1', newsletterId: NID }, { id: 'c2', newsletterId: NID }, { id: 'c3', newsletterId: NID }] as NewsletterClip[];
    const links = [
      link({ ownerType: 'clip', ownerId: 'c1', slot: 'tiktok' }),
      link({ ownerType: 'clip', ownerId: 'c2', url: ' ' }),
      link({ ownerType: 'newsletter', ownerId: 'c3' }),
    ];
    expect(clipsMissingLinks(clips, links).map((c) => c.id)).toEqual(['c2', 'c3']);
  });
  it('ready to publish requires a horizontal youtube/facebook link', () => {
    expect(isReadyToPublish(NID, [])).toBe(false);
    expect(isReadyToPublish(NID, [link({ slot: 'tiktok' })])).toBe(false);
    expect(isReadyToPublish(NID, [link({ slot: 'youtube', url: '' })])).toBe(false);
    expect(isReadyToPublish(NID, [link({ ownerId: 'x' })])).toBe(false);
    expect(isReadyToPublish(NID, [link({ slot: 'youtube' })])).toBe(true);
    expect(isReadyToPublish(NID, [link({ slot: 'facebook', platform: 'facebook' })])).toBe(true);
  });
});

describe('checkStaffSlot', () => {
  const nl = (id: string, date: string, time: string): Newsletter =>
    ({ id, date, slotIndex: 0, time, status: 'draft' }) as Newsletter;
  const tk = (nid: string, staffId: string | null): NewsletterTask =>
    ({ id: nid + 't', newsletterId: nid, kind: 'script', staffId }) as NewsletterTask;
  const base = { staffId: 's1', busySlots: [] as BusySlot[], newsletters: [] as Newsletter[], tasks: [] as NewsletterTask[] };
  const iv = newsletterInterval(nl('new', '2026-03-02', '07:00'), 60);

  it('interval uses VN time', () => {
    expect(iv.start.toISOString()).toBe(fromLocalInput('2026-03-02', '07:00'));
    expect(iv.end.getTime() - iv.start.getTime()).toBe(3_600_000);
  });
  it('no issues when free', () => expect(checkStaffSlot({ ...base, interval: iv })).toEqual([]));
  it('busy overlap warns', () => {
    const busy = { staffId: 's1', startAt: fromLocalInput('2026-03-02', '07:30'), endAt: fromLocalInput('2026-03-02', '09:00') } as BusySlot;
    const r = checkStaffSlot({ ...base, interval: iv, busySlots: [busy] });
    expect(r).toHaveLength(1);
    expect(r[0].level).toBe('warn');
    expect(r[0].code).toBe('BUSY_OVERLAP');
  });
  it('other staff busy ignored; touching ends do not overlap', () => {
    const o = { staffId: 's2', startAt: fromLocalInput('2026-03-02', '07:00'), endAt: fromLocalInput('2026-03-02', '08:00') } as BusySlot;
    const t = { staffId: 's1', startAt: fromLocalInput('2026-03-02', '08:00'), endAt: fromLocalInput('2026-03-02', '09:00') } as BusySlot;
    expect(checkStaffSlot({ ...base, interval: iv, busySlots: [o, t] })).toEqual([]);
  });
  it('same staff on another overlapping newsletter warns; excludeId skips it', () => {
    const args = { ...base, interval: iv, newsletters: [nl('o', '2026-03-02', '07:30')], tasks: [tk('o', 's1')] };
    const r = checkStaffSlot(args);
    expect(r).toHaveLength(1);
    expect(r[0].level).toBe('warn');
    expect(r[0].refId).toBe('o');
    expect(checkStaffSlot({ ...args, excludeId: 'o' })).toEqual([]);
  });
  it('different staff or non-overlapping newsletter is fine', () => {
    expect(checkStaffSlot({ ...base, interval: iv, newsletters: [nl('o', '2026-03-02', '07:30')], tasks: [tk('o', 's2')] })).toEqual([]);
    expect(checkStaffSlot({ ...base, interval: iv, newsletters: [nl('o', '2026-03-02', '08:00')], tasks: [tk('o', 's1')] })).toEqual([]);
  });
  it('honours durationMin and the VN midnight boundary', () => {
    const late = newsletterInterval(nl('n', '2026-03-02', '23:30'), 60); // ends 00:30 VN next day
    expect(checkStaffSlot({ ...base, interval: late, newsletters: [nl('o', '2026-03-03', '00:15')], tasks: [tk('o', 's1')], durationMin: 60 })).toHaveLength(1);
    expect(checkStaffSlot({ ...base, interval: late, newsletters: [nl('p', '2026-03-02', '00:15')], tasks: [tk('p', 's1')] })).toEqual([]);
  });
});
