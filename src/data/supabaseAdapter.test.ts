import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAdapter, normalizeRow, prepareRow, tableOf, toCamel, toSnake } from './supabaseAdapter';

describe('supabaseAdapter row mapping', () => {
  it('normalises timestamptz strings to ISO Z', () => {
    const r = normalizeRow({ id: 'x', startAt: '2026-09-25 01:45:00+07', createdAt: '2026-09-24T18:45:00+00:00', deadlineAt: null, title: '2026-01-01' });
    expect(r.startAt).toBe('2026-09-24T18:45:00.000Z');
    expect(r.createdAt).toBe('2026-09-24T18:45:00.000Z');
    expect(r.deadlineAt).toBeNull();
    expect(r.title).toBe('2026-01-01'); // non-At keys untouched
  });
  it('keeps plain YYYY-MM-DD dates unchanged even for *At keys', () => {
    expect(normalizeRow({ publishedAt: '2026-12-08' }).publishedAt).toBe('2026-12-08');
  });
  it('maps phase 6 collections to snake_case tables', () => {
    expect(tableOf('adBrands')).toBe('ad_brands');
    expect(tableOf('matchAdBrands')).toBe('match_ad_brands');
    expect(tableOf('newsletterAdBrands')).toBe('newsletter_ad_brands');
    expect(tableOf('productCategories')).toBe('product_categories');
    expect(tableOf('slotCategoryMap')).toBe('slot_category_map');
  });
  it("converts '' id-like fields to null before writes", () => {
    const r = prepareRow({ stageId: '', seasonId: 'abc', note: '', competitionId: '' });
    expect(r).toEqual({ stageId: null, seasonId: 'abc', note: '', competitionId: null });
  });
  it('snake/camel round trip', () => {
    expect(toSnake('homeParticipantId')).toBe('home_participant_id');
    expect(toCamel('home_participant_id')).toBe('homeParticipantId');
  });
  it('maps new collection and sync fields', () => {
    expect(tableOf('contentLinks')).toBe('content_links');
    expect(tableOf('newsletterClips')).toBe('newsletter_clips');
    expect(tableOf('posterTypes')).toBe('poster_types');
    expect(tableOf('newsletterTasks')).toBe('newsletter_tasks');
    expect(toSnake('priorityOverride')).toBe('priority_override');
    expect(toSnake('sheetMissingAt')).toBe('sheet_missing_at');
    expect(toSnake('scheduleSync')).toBe('schedule_sync');
    expect(toCamel('owner_type')).toBe('ownerType');
    expect(normalizeRow({ publishedAt: '2026-03-01 00:30:00+07', sheetMissingAt: null }).publishedAt).toBe('2026-02-28T17:30:00.000Z');
  });
});

describe('supabaseAdapter updateMany', () => {
  const fake = () => {
    const calls: string[] = [];
    const builder = (op: string, patch?: unknown) => {
      const done = Promise.resolve({ error: null, status: 200 });
      return {
        eq: (_c: string, id: string) => (calls.push(`${op}.eq:${id}:${JSON.stringify(patch)}`), done),
        in: (_c: string, ids: string[]) => (calls.push(`${op}.in:${ids.length}:${JSON.stringify(patch)}`), done),
      };
    };
    const sb = {
      from: () => ({
        update: (p: unknown) => builder('update', p),
        upsert: vi.fn(() => (calls.push('upsert'), Promise.resolve({ error: null }))),
      }),
    } as unknown as SupabaseClient;
    return { calls, adapter: createSupabaseAdapter(sb) };
  };
  it('identical patches -> one update().in()', async () => {
    const { calls, adapter } = fake();
    await adapter.updateMany('matches', [{ id: 'a', patch: { note: 'x' } }, { id: 'b', patch: { note: 'x' } }] as never);
    expect(calls).toEqual(['update.in:2:{"note":"x"}']);
  });
  it('distinct patches -> per-row update().eq(); never upsert', async () => {
    const { calls, adapter } = fake();
    await adapter.updateMany('matches', [{ id: 'a', patch: { note: '1' } }, { id: 'b', patch: { note: '2' } }, { id: 'c', patch: { note: '3' } }] as never);
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.startsWith('update.eq:'))).toBe(true);
    expect(calls.includes('upsert')).toBe(false);
  });
  it('chunks ids at 200', async () => {
    const { calls, adapter } = fake();
    await adapter.updateMany('matches', Array.from({ length: 450 }, (_, i) => ({ id: 'i' + i, patch: { note: 'x' } })) as never);
    expect(calls.map((c) => c.split(':')[1])).toEqual(['200', '200', '50']);
  });
  it("prepareRow converts '' timestamps to null", () => {
    expect(prepareRow({ createdAt: '', updatedAt: '', name: '' })).toEqual({ createdAt: null, updatedAt: null, name: '' });
  });
});
