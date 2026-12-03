import { describe, expect, it } from 'vitest';
import { normalizeRow, prepareRow, tableOf, toCamel, toSnake } from './supabaseAdapter';

describe('supabaseAdapter row mapping', () => {
  it('normalises timestamptz strings to ISO Z', () => {
    const r = normalizeRow({ id: 'x', startAt: '2026-09-25 01:45:00+07', createdAt: '2026-09-24T18:45:00+00:00', deadlineAt: null, title: '2026-01-01' });
    expect(r.startAt).toBe('2026-09-24T18:45:00.000Z');
    expect(r.createdAt).toBe('2026-09-24T18:45:00.000Z');
    expect(r.deadlineAt).toBeNull();
    expect(r.title).toBe('2026-01-01'); // non-At keys untouched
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
