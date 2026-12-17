import type { MatchLiveScore } from '@/types';

/** API-Football short status -> Vietnamese label. */
export const LIVE_STATUS_LABEL: Record<string, string> = {
  TBD: 'Chưa có giờ',
  NS: 'Chưa đá',
  '1H': 'Hiệp 1',
  HT: 'Nghỉ giữa hiệp',
  '2H': 'Hiệp 2',
  ET: 'Hiệp phụ',
  BT: 'Nghỉ trước hiệp phụ',
  P: 'Luân lưu',
  SUSP: 'Tạm dừng',
  INT: 'Gián đoạn',
  LIVE: 'Đang đá',
  FT: 'Kết thúc',
  AET: 'Kết thúc (hiệp phụ)',
  PEN: 'Kết thúc (luân lưu)',
  PST: 'Hoãn',
  CANC: 'Hủy',
  ABD: 'Bỏ dở',
  AWD: 'Xử thắng',
  WO: 'Xử thắng',
};

const LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);
const FINAL = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);

export const isLiveStatus = (s?: string | null) => !!s && LIVE.has(s);
/** Finished with a result (not postponed / cancelled / abandoned). */
export const isFinalStatus = (s?: string | null) => !!s && FINAL.has(s);
export const hasScore = (r?: Pick<MatchLiveScore, 'homeGoals' | 'awayGoals'> | null) => r?.homeGoals != null && r?.awayGoals != null;

/** "2 - 1", with penalties "1 - 1 (4-3 pen)". Empty when no score yet. */
export function scoreText(r?: MatchLiveScore | null): string {
  if (!r || !hasScore(r)) return '';
  const base = `${r.homeGoals} - ${r.awayGoals}`;
  return r.homePen != null && r.awayPen != null ? `${base} (${r.homePen}-${r.awayPen} pen)` : base;
}

/** Minute while in play: 67', 45+2'; label for breaks / end. */
export function minuteText(r?: MatchLiveScore | null): string {
  const s = r?.statusShort;
  if (!s) return '';
  if ((s === '1H' || s === '2H' || s === 'ET' || s === 'LIVE') && r?.elapsed != null) return r.extraTime ? `${r.elapsed}+${r.extraTime}'` : `${r.elapsed}'`;
  if (s === 'HT') return 'HT';
  if (isFinalStatus(s)) return s === 'FT' ? 'KT' : s === 'AET' ? 'KT (HP)' : s === 'PEN' ? 'KT (PEN)' : 'KT';
  return LIVE_STATUS_LABEL[s] ?? s;
}

/** A manager turned live scores off for this match. */
export const isUnfollowed = (r?: MatchLiveScore | null) => !!r && r.linkMode === 'manual' && !r.apiFixtureId;
