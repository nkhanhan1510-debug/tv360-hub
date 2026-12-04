import { describe, expect, it } from 'vitest';
import type { Assignment, AssignmentRole, ContentLink, Match } from '@/types';
import {
  detectPlatform, effectivePriority, expectedPlatform, highlightStatus, isHighlightTracked, isHot,
  isPlatformMismatch, MATCH_LINK_SLOT_LIST, missingRoles, resolveMatchRoles, sortHotFirstWithinDay, HIGHLIGHT_STATUS_LABEL,
} from './index';

const m = (o: Partial<Match> = {}): Match =>
  ({ id: 'm1', startAt: '2026-03-01T10:00:00.000Z', durationMin: 120, priority: 'normal', status: 'scheduled', ...o }) as Match;
const link = (o: Partial<ContentLink> = {}): ContentLink =>
  ({ ownerType: 'match', ownerId: 'm1', slot: 'hl_youtube', url: 'https://youtu.be/x', ...o }) as ContentLink;
const START = new Date('2026-03-01T10:00:00.000Z').getTime();

describe('highlightStatus', () => {
  it('upcoming before start', () => expect(highlightStatus(m(), [], START - 1)).toBe('upcoming'));
  it('live at start', () => expect(highlightStatus(m(), [], new Date(START))).toBe('live'));
  it('awaiting at end', () => expect(highlightStatus(m(), [], START + 120 * 60000)).toBe('awaiting'));
  it('finished status is awaiting', () => expect(highlightStatus(m({ status: 'finished' }), [], START - 1)).toBe('awaiting'));
  it('publishedAt wins', () => expect(highlightStatus(m({ publishedAt: '2026-03-02' }), [], START - 1)).toBe('published'));
  it('hl_youtube link publishes', () => expect(highlightStatus(m(), [link()], START - 1)).toBe('published'));
  it('ignores empty, other slot, other match, other owner', () => {
    const ls = [link({ url: '  ' }), link({ slot: 'hl_facebook' }), link({ ownerId: 'x' }), link({ ownerType: 'poster' })];
    expect(highlightStatus(m(), ls, START - 1)).toBe('upcoming');
  });
  it('cancelled/postponed stay upcoming but published wins', () => {
    expect(highlightStatus(m({ status: 'cancelled' }), [], START + 1e9)).toBe('upcoming');
    expect(highlightStatus(m({ status: 'postponed' }), [], START + 1e9)).toBe('upcoming');
    expect(highlightStatus(m({ status: 'cancelled', publishedAt: 'x' }), [], START)).toBe('published');
    expect(isHighlightTracked(m({ status: 'cancelled' }))).toBe(false);
    expect(isHighlightTracked(m())).toBe(true);
  });
  it('defaults now to Date.now', () => expect(highlightStatus(m({ startAt: '2000-01-01T00:00:00Z' }), [])).toBe('awaiting'));
  it('has labels', () => expect(HIGHLIGHT_STATUS_LABEL.published).toBe('Đã public'));
});

describe('hot', () => {
  it('priority resolution', () => {
    expect(effectivePriority(m({ priorityOverride: 'normal', sheetHot: true, priority: 'big' }))).toBe('normal');
    expect(effectivePriority(m({ priorityOverride: null, sheetHot: true }))).toBe('big');
    expect(effectivePriority(m({ priority: 'high' }))).toBe('high');
    expect(isHot(m({ sheetHot: true }))).toBe(true);
    expect(isHot(m())).toBe(false);
  });
  it('sorts HOT first within a local day, days ascending, stable', () => {
    const d = (day: number, h: number) => `2026-03-0${day}T${String(h).padStart(2, '0')}:00:00+07:00`;
    const a = m({ id: 'a', startAt: d(1, 8) });
    const b = m({ id: 'b', startAt: d(1, 20), sheetHot: true });
    const c = m({ id: 'c', startAt: d(1, 9), sheetHot: true });
    const e = m({ id: 'e', startAt: d(2, 1), sheetHot: true });
    const f = m({ id: 'f', startAt: d(1, 8) });
    const input = [e, f, b, a, c];
    const out = sortHotFirstWithinDay(input).map((x) => x.id);
    expect(out).toEqual(['c', 'b', 'f', 'a', 'e']);
    expect(input[0]).toBe(e);
  });
  it('groups days in Vietnam time regardless of browser TZ', () => {
    // 23:30 VN on day 1 (= 16:30Z) vs 00:30 VN on day 2 (= 17:30Z day 1)
    const late = m({ id: 'late', startAt: '2026-03-01T23:30:00+07:00' });
    const early = m({ id: 'early', startAt: '2026-03-02T00:30:00+07:00', sheetHot: true });
    expect(sortHotFirstWithinDay([early, late]).map((x) => x.id)).toEqual(['late', 'early']);
  });
});

describe('missingRoles', () => {
  const roles = [
    { id: 'r1', code: 'main' }, { id: 'r2', code: 'support' }, { id: 'r5' },
  ] as AssignmentRole[];
  const a = (roleId: string, status: Assignment['status'] = 'published', matchId = 'm1') =>
    ({ matchId, roleId, status }) as Assignment;
  it('all missing', () => expect(missingRoles(m(), [], roles)).toEqual(['main']));
  it('active fills; cancelled/reassigned/other match do not', () => {
    const bad = [a('r1', 'cancelled'), a('r1', 'reassigned'), a('r1', 'published', 'other'), a('r5')];
    expect(missingRoles(m(), bad, roles)).toEqual(['main']);
    expect(missingRoles(m(), [a('r1', 'draft')], roles)).toEqual([]);
    expect(missingRoles(m(), [a('r2')], roles)).toEqual(['main']); // support is optional, does not satisfy main
  });
  it('unresolvable main role is never reported missing', () => expect(missingRoles(m(), [a('r1')], [roles[1]])).toEqual([]));
  it('legacy names without codes resolve', () => {
    const legacy = [{ id: 'l1', name: 'Trực chính' }, { id: 'l2', name: 'Hỗ trợ' }] as AssignmentRole[];
    expect(missingRoles(m(), [], legacy)).toEqual(['main']);
    expect(missingRoles(m(), [a('l1')], legacy)).toEqual([]);
  });
  it('no resolvable roles -> no warnings', () => expect(missingRoles(m(), [], [{ id: 'x', name: 'Khác' }] as AssignmentRole[])).toEqual([]));
});

describe('resolveMatchRoles', () => {
  it('prefers codes', () => {
    const r = resolveMatchRoles([{ id: 'a', name: 'Trực chính' }, { id: 'b', code: 'main', name: 'X' }, { id: 'c', code: 'support', name: 'Y' }] as AssignmentRole[]);
    expect([r.main?.id, r.support?.id]).toEqual(['b', 'c']);
  });
  it('falls back to legacy names', () => {
    const r = resolveMatchRoles([{ id: 'a', name: ' Phụ trách chính ' }, { id: 'c', name: 'hỗ trợ' }] as AssignmentRole[]);
    expect([r.main?.id, r.support?.id]).toEqual(['a', 'c']);
  });
  it('prefers active over inactive', () => {
    const r = resolveMatchRoles([{ id: 'o', code: 'main', isActive: false }, { id: 'n', name: 'Trực chính' }] as unknown as AssignmentRole[]);
    expect(r.main?.id).toBe('n');
  });
  it('none -> empty', () => expect(resolveMatchRoles([])).toEqual({}));
});

describe('links', () => {
  it('slot list order and labels', () => {
    expect(MATCH_LINK_SLOT_LIST.map((s) => s.label)).toEqual([
      'Poster kết quả', 'Highlight YouTube', 'Highlight Facebook', 'Highlight dọc Facebook',
      'Highlight dọc TikTok', 'Key moment Facebook', 'Key moment YouTube', 'Key moment TikTok',
    ]);
  });
  it.each([
    ['https://www.youtube.com/watch?v=1', 'youtube'], ['https://youtu.be/1', 'youtube'],
    ['https://youtube.com/shorts/abc', 'youtube'], ['https://m.facebook.com/x', 'facebook'],
    ['fb.watch/abc', 'facebook'], ['https://www.tiktok.com/@a/video/1', 'tiktok'],
    ['https://vm.tiktok.com/abc', 'tiktok'], ['https://example.com', 'other'],
    ['https://www.instagram.com/p/abc', 'instagram'], ['https://www.threads.net/@a/post/1', 'threads'],
    ['https://notyoutube.com', 'other'], ['', 'other'], ['http://', 'other'],
  ])('detectPlatform %s', (u, p) => expect(detectPlatform(u)).toBe(p));
  it('expected platform and mismatch', () => {
    expect(expectedPlatform('hl_youtube')).toBe('youtube');
    expect(expectedPlatform('poster_result')).toBeNull();
    expect(isPlatformMismatch('poster_result', 'https://x.com')).toBe(false);
    expect(isPlatformMismatch('hl_youtube', 'https://youtu.be/1')).toBe(false);
    expect(isPlatformMismatch('hl_youtube', 'https://facebook.com/1')).toBe(true);
  });
});
