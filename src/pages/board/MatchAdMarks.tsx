import { useCollection } from '@/data';
import { AdBadges, brandsFor, ExclusiveBadge } from '@/features/ads';
import type { Match } from '@/types';

/** "ĐỘC QUYỀN" badge + "QC: <brand>" badges of a match (renders nothing when neither applies). */
export function MatchAdMarks({ match, className }: { match: Pick<Match, 'id' | 'isExclusive'>; className?: string }) {
  const brands = useCollection('adBrands');
  const joins = useCollection('matchAdBrands');
  const mine = brandsFor('match', match.id, joins, brands);
  if (!match.isExclusive && !mine.length) return null;
  return (
    <span data-testid="match-ad-marks" className={`inline-flex flex-wrap items-center gap-1 ${className ?? ''}`}>
      {match.isExclusive && <ExclusiveBadge />}
      <AdBadges brands={mine} />
    </span>
  );
}
