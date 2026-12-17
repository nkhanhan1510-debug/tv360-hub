import { cn } from '@/lib/cn';
import type { Match } from '@/types';
import { TeamLogo, type TeamLogoSize } from './TeamLogo';
import { useMatchTeams } from './useMatchTeams';

export interface MatchTitleProps {
  match: Pick<Match, 'title' | 'homeParticipantId' | 'awayParticipantId'>;
  size?: TeamLogoSize;
  /** classes for the outer element (text size, weight, color...) */
  className?: string;
  /** render as a block-level flex row instead of inline */
  block?: boolean;
}

/**
 * The match title with the two team logos: "[logo] Home vs Away [logo]".
 * The title text is kept exactly as written; matches without two teams (F1 sessions...) show the title only.
 */
export function MatchTitle({ match, size = 'sm', className, block }: MatchTitleProps) {
  const teams = useMatchTeams(match);
  const Root = block ? 'div' : 'span';
  const rootCls = cn(block ? 'flex' : 'inline-flex max-w-full align-middle', 'min-w-0 items-center gap-1.5', className);
  if (!teams) return <Root className={cn(rootCls, 'block truncate')}>{match.title}</Root>;
  if (teams.fromTitle)
    return (
      <Root className={rootCls} title={match.title}>
        <TeamLogo name={teams.home.name} logoUrl={teams.home.logoUrl} size={size} />
        <span className="min-w-0 truncate">{match.title}</span>
        <TeamLogo name={teams.away.name} logoUrl={teams.away.logoUrl} size={size} />
      </Root>
    );
  return (
    <Root className={rootCls} title={match.title}>
      <span className="inline-flex shrink-0 items-center -space-x-1">
        <TeamLogo name={teams.home.name} logoUrl={teams.home.logoUrl} size={size} />
        <TeamLogo name={teams.away.name} logoUrl={teams.away.logoUrl} size={size} />
      </span>
      <span className="min-w-0 truncate">{match.title}</span>
    </Root>
  );
}
