import type { MatchLiveScore } from '@/types';

/** The chip shows "Đang diễn ra" for this long after kick-off (no API request), then "Kết thúc". */
export const PLAYING_MIN = 120;

/** Status labels for the match drawer. */
export const LIVE_STATUS_LABEL: Record<string, string> = {
  FT: 'Kết thúc',
  AET: 'Kết thúc (hiệp phụ)',
  PEN: 'Kết thúc (luân lưu)',
  AWD: 'Xử thắng',
  WO: 'Xử thắng',
  PST: 'Hoãn',
  CANC: 'Hủy',
  ABD: 'Bỏ dở',
};

const RESULT = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);
const CALLED_OFF = new Set(['PST', 'CANC', 'ABD']);

/** Finished with a result (not postponed / cancelled / abandoned). */
export const isFinalStatus = (s?: string | null) => !!s && RESULT.has(s);
export const hasScore = (r?: Pick<MatchLiveScore, 'homeGoals' | 'awayGoals'> | null) => r?.homeGoals != null && r?.awayGoals != null;

/** "2 - 1", with penalties "1 - 1 (4-3 pen)". Empty unless the row holds a final result. */
export function scoreText(r?: MatchLiveScore | null): string {
  if (!r || !isFinalStatus(r.statusShort) || !hasScore(r)) return '';
  const base = `${r.homeGoals} - ${r.awayGoals}`;
  return r.homePen != null && r.awayPen != null ? `${base} (${r.homePen}-${r.awayPen} pen)` : base;
}

/** A manager turned the score off for this match. */
export const isUnfollowed = (r?: MatchLiveScore | null) => !!r && r.linkMode === 'manual' && !r.apiFixtureId;

export type MatchPhase = 'before' | 'playing' | 'ended' | 'calledOff';

/**
 * Where a match stands, from its kick-off time alone, unless the result row says it was called off.
 * playing: from kick-off for PLAYING_MIN minutes (or until a result arrives); ended: after that.
 */
export function matchPhase(startAt: string, row: MatchLiveScore | null | undefined, nowMs: number): MatchPhase {
  if (row && CALLED_OFF.has(row.statusShort ?? '')) return 'calledOff';
  const k = Date.parse(startAt);
  if (!Number.isFinite(k) || nowMs < k) return 'before';
  if (isFinalStatus(row?.statusShort)) return 'ended';
  return nowMs < k + PLAYING_MIN * 60000 ? 'playing' : 'ended';
}

export interface ChipInfo {
  phase: Exclude<MatchPhase, 'before'>;
  label: string;
  score: string;
}

/** What the chip shows, or null (before kick-off, or turned off by a manager). */
export function chipInfo(startAt: string, row: MatchLiveScore | null | undefined, nowMs: number): ChipInfo | null {
  if (isUnfollowed(row)) return null;
  const phase = matchPhase(startAt, row, nowMs);
  if (phase === 'before') return null;
  if (phase === 'playing') return { phase, label: 'Đang diễn ra', score: '' };
  if (phase === 'calledOff') return { phase, label: LIVE_STATUS_LABEL[row?.statusShort ?? ''] ?? 'Hoãn', score: '' };
  const s = row?.statusShort;
  const label = s === 'AET' ? 'Kết thúc (HP)' : s === 'PEN' ? 'Kết thúc (PEN)' : 'Kết thúc';
  return { phase, label, score: scoreText(row) };
}
