import { useMemo } from 'react';
import { useCollection } from '@/data';
import type { ID, MatchLiveScore } from '@/types';

/** Live score rows by match id (reactive; rows arrive by realtime from the Edge Function). */
export function useLiveScoreMap(): Map<ID, MatchLiveScore> {
  const rows = useCollection('matchLiveScores');
  return useMemo(() => new Map(rows.map((r) => [r.matchId, r])), [rows]);
}

export function useLiveScore(matchId: ID | null | undefined): MatchLiveScore | undefined {
  const rows = useCollection('matchLiveScores');
  return useMemo(() => (matchId ? rows.find((r) => r.matchId === matchId) : undefined), [rows, matchId]);
}
