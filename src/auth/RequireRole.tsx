import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { EmptyState } from '@/components/ui/Misc';
import type { SystemRole } from '@/types';
import { useAuth } from './AuthContext';
import type { Action } from './permissions';

/**
 * Renders children only if the current user has one of `roles` OR may perform `action`.
 * Otherwise renders `fallback` (default: "Không có quyền truy cập" empty state).
 * Use `fallback={null}` to simply hide buttons.
 */
export function RequireRole({
  roles,
  action,
  fallback,
  children,
}: {
  roles?: SystemRole[];
  action?: Action;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const { role, can } = useAuth();
  const ok = (roles ? !!role && roles.includes(role) : true) && (action ? can(action) : true);
  if (ok) return <>{children}</>;
  if (fallback !== undefined) return <>{fallback}</>;
  return (
    <EmptyState
      icon={<ShieldAlert size={32} strokeWidth={1.5} />}
      title="Không có quyền truy cập"
      description="Tài khoản của bạn không có quyền xem trang này. Liên hệ Admin nếu cần cấp quyền."
      className="mt-10"
    />
  );
}
