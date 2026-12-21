import { cn } from '@/lib/cn';
import type { Match, MatchLiveScore } from '@/types';
import { chipInfo } from './status';
import { useIsFootball, useLiveScore, useNowMs } from './useLiveScores';

export interface LiveScoreChipProps {
  startAt: string;
  row?: MatchLiveScore | null;
  nowMs: number;
  className?: string;
}

/** "Đang diễn ra" (red, pulsing dot) from kick-off, then "Kết thúc 2 - 1" (grey). Nothing before kick-off. */
export function LiveScoreChip({ startAt, row, nowMs, className }: LiveScoreChipProps) {
  const info = chipInfo(startAt, row, nowMs);
  if (!info) return null;
  const playing = info.phase === 'playing';
  return (
    <span
      data-live={playing ? 'true' : undefined}
      title={info.score ? `${row?.homeName ?? ''} ${info.score} ${row?.awayName ?? ''} · ${info.label}`.trim() : info.label}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums',
        playing ? 'border-red-600 bg-red-600 text-white' : 'border-border bg-bg-muted text-fg',
        className,
      )}
    >
      {playing && <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />}
      {info.score}
      <span className={cn('font-medium', playing ? 'text-white' : 'text-fg-muted')}>{info.label}</span>
    </span>
  );
}

/** Same chip for a match from the schedule (football only). */
export function LiveScoreBadge({ match, className }: { match: Pick<Match, 'id' | 'startAt' | 'competitionId'>; className?: string }) {
  const row = useLiveScore(match.id);
  const football = useIsFootball(match);
  const nowMs = useNowMs();
  if (!football) return null;
  return <LiveScoreChip startAt={match.startAt} row={row} nowMs={nowMs} className={className} />;
}
