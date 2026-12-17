import { cn } from '@/lib/cn';
import type { ID, MatchLiveScore } from '@/types';
import { hasScore, isFinalStatus, isLiveStatus, LIVE_STATUS_LABEL, minuteText, scoreText } from './status';
import { useLiveScore } from './useLiveScores';

export interface LiveScoreChipProps {
  row?: MatchLiveScore | null;
  className?: string;
}

/** Compact score chip: red with a pulsing dot while in play, grey once finished. Renders nothing before kick-off. */
export function LiveScoreChip({ row, className }: LiveScoreChipProps) {
  if (!row || !hasScore(row)) return null;
  const live = isLiveStatus(row.statusShort);
  const final = isFinalStatus(row.statusShort);
  if (!live && !final) return null;
  const label = LIVE_STATUS_LABEL[row.statusShort ?? ''] ?? row.statusShort ?? '';
  return (
    <span
      data-live={live ? 'true' : undefined}
      title={`${row.homeName ?? ''} ${scoreText(row)} ${row.awayName ?? ''} · ${label}`.trim()}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums',
        live ? 'border-red-600 bg-red-600 text-white' : 'border-border bg-bg-muted text-fg',
        className,
      )}
    >
      {live && <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />}
      {scoreText(row)}
      <span className={cn('font-medium', live ? 'text-white/90' : 'text-fg-muted')}>{minuteText(row)}</span>
    </span>
  );
}

/** Same chip, looked up by match id. */
export function LiveScoreBadge({ matchId, className }: { matchId: ID; className?: string }) {
  const row = useLiveScore(matchId);
  return <LiveScoreChip row={row} className={className} />;
}
