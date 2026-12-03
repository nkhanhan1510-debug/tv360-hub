import { CompetitionAvatar } from '@/components/shared/CompetitionAvatar';
import { Badge } from '@/components/ui';
import { LICENSE_STATUS_LABEL, type LicenseStatus } from '@/types';

/** Kept for existing imports; the shared CompetitionAvatar is the implementation. */
export const CompetitionLogo = CompetitionAvatar;

const LICENSE_VARIANT: Record<LicenseStatus, 'success' | 'outline' | 'info'> = { active: 'success', expired: 'outline', upcoming: 'info' };

export function LicenseBadge({ status }: { status: LicenseStatus }) {
  return (
    <Badge variant={LICENSE_VARIANT[status]} dot>
      {LICENSE_STATUS_LABEL[status]}
    </Badge>
  );
}
