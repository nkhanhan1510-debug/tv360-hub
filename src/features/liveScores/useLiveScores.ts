import { useEffect, useMemo, useState } from 'react';
import { useCollection } from '@/data';
import type { ID, Match, MatchLiveScore } from '@/types';
import { isFootballSport } from './sport';

/** Result rows by match id (reactive; rows arrive by realtime from the Edge Function). */
export function useLiveScoreMap(): Map<ID, MatchLiveScore> {
  const rows = useCollection('matchLiveScores');
  return useMemo(() => new Map(rows.map((r) => [r.matchId, r])), [rows]);
}

export function useLiveScore(matchId: ID | null | undefined): MatchLiveScore | undefined {
  const rows = useCollection('matchLiveScores');
  return useMemo(() => (matchId ? rows.find((r) => r.matchId === matchId) : undefined), [rows, matchId]);
}

/** Current time, refreshed every `intervalMs` so "Đang diễn ra" turns into "Kết thúc" on its own. */
export function useNowMs(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** True when the match belongs to a football competition (the only sport with a result from the API). */
export function useIsFootball(match: Pick<Match, 'competitionId'> | null | undefined): boolean {
  const competitions = useCollection('competitions');
  const sports = useCollection('sports');
  return useMemo(() => {
    const c = competitions.find((x) => x.id === match?.competitionId);
    const s = sports.find((x) => x.id === c?.sportId);
    return isFootballSport(s?.name);
  }, [competitions, sports, match?.competitionId]);
}
