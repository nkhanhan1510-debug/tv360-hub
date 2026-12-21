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

/**
 * Red "ĐANG ĐÁ" (pulsing dot) from kick-off; then a green "KẾT THÚC" tag joined to a white box with the score
 * in bold ("KẾT THÚC | 2 - 0"), or the green tag alone when there is no score. Nothing before kick-off.
 */
export function LiveScoreChip({ startAt, row, nowMs, className }: LiveScoreChipProps) {
  const info = chipInfo(startAt, row, nowMs);
  if (!info) return null;
  const tag = 'whitespace-nowrap px-2 py-0.5 text-[10px] font-bold uppercase leading-4 tracking-wide';
  if (info.phase === 'playing') {
    return (
      <span data-live="true" title={info.label} className={cn('inline-flex items-center gap-1 rounded-full bg-red-600 text-white', tag, className)}>
        <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
        {info.label}
      </span>
    );
  }
  if (info.phase === 'calledOff') {
    return <span title={info.label} className={cn('inline-flex rounded-full border border-border bg-bg-muted text-fg-muted', tag, className)}>{info.label}</span>;
  }
  return (
    <span
      title={info.score ? `${row?.homeName ?? ''} ${info.score} ${row?.awayName ?? ''} · ${info.label}`.trim() : info.label}
      className={cn('inline-flex items-stretch whitespace-nowrap align-middle', className)}
    >
      <span className={cn('border border-green-700 bg-green-700 text-white', tag, info.score ? 'rounded-l-full' : 'rounded-full')}>{info.label}</span>
      {info.score && (
        <span className="rounded-r-full border border-l-0 border-green-700 bg-white px-2 text-[13px] font-extrabold leading-4 text-gray-900 tabular-nums flex items-center">
          {info.score}
        </span>
      )}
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
