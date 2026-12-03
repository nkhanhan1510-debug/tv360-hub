import { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';
import { contrastText, initialsOf } from '@/pages/competitions/lib/helpers';
import type { Competition } from '@/types';

export type CompetitionAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

type Props = {
  competition: Pick<Competition, 'name' | 'shortName' | 'logoUrl' | 'primaryColor'> & { secondaryColor?: string };
  size?: CompetitionAvatarSize;
  className?: string;
};

const DIM: Record<CompetitionAvatarSize, string> = {
  xs: 'h-6 w-6 text-[9px]',
  sm: 'h-8 w-8 text-[10px]',
  md: 'h-12 w-12 text-sm',
  lg: 'h-16 w-16 text-base',
  xl: 'h-20 w-20 text-lg',
};

/** Square, rounded competition avatar: center-cropped image, or initials on the brand color. */
export function CompetitionAvatar({ competition: c, size = 'md', className }: Props) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [c.logoUrl]);
  const base = cn('shrink-0 overflow-hidden rounded-lg shadow-sm', DIM[size], className);
  if (c.logoUrl && !broken)
    return (
      <div className={cn(base, 'bg-white ring-1 ring-black/5')}>
        <img src={c.logoUrl} alt={c.name} className="h-full w-full object-cover" onError={() => setBroken(true)} />
      </div>
    );
  return (
    <div
      className={cn(base, 'flex items-center justify-center font-bold')}
      style={{ backgroundColor: c.primaryColor, color: contrastText(c.primaryColor) }}
      title={c.name}
    >
      {initialsOf(c)}
    </div>
  );
}
