import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/cn';
import { logoSourcesOf, teamColor, teamInitials } from './names';

export type TeamLogoSize = 'xs' | 'sm' | 'md' | 'lg';

const DIM: Record<TeamLogoSize, string> = {
  xs: 'h-4 w-4 text-[7px]',
  sm: 'h-5 w-5 text-[8px]',
  md: 'h-6 w-6 text-[9px]',
  lg: 'h-9 w-9 text-xs',
};

export interface TeamLogoProps {
  /** team name as shown (used for the flag of a national team and the fallback initials) */
  name: string;
  /** participant.logoUrl, when known */
  logoUrl?: string | null;
  size?: TeamLogoSize;
  className?: string;
}

/** Round team logo: the team's own logo, else its national flag, else its initials on a stable color. */
export function TeamLogo({ name, logoUrl, size = 'sm', className }: TeamLogoProps) {
  const sources = useMemo(() => logoSourcesOf(name, logoUrl), [name, logoUrl]);
  const [failed, setFailed] = useState(0);
  useEffect(() => setFailed(0), [sources]);
  const src = sources[failed];
  const base = cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full', DIM[size], className);
  if (src)
    return (
      <span className={cn(base, 'bg-white ring-1 ring-black/10')} title={name} data-testid="team-logo">
        <img
          src={src}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain p-[1px]"
          onError={() => setFailed((n) => n + 1)}
        />
      </span>
    );
  return (
    <span className={cn(base, 'font-bold leading-none text-white')} style={{ backgroundColor: teamColor(name) }} title={name} aria-hidden="true" data-testid="team-logo-fallback">
      {teamInitials(name)}
    </span>
  );
}
