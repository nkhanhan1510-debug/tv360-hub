import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-lg border border-border bg-surface shadow-sm', className)} {...rest} />;
}

export function CardHeader({
  title,
  description,
  actions,
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 border-b border-border px-4 py-3', className)}>
      <div className="min-w-0">
        {title && <h3 className="truncate text-sm font-semibold text-fg">{title}</h3>}
        {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-4', className)} {...rest} />;
}

export function CardFooter({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center justify-end gap-2 border-t border-border px-4 py-3', className)} {...rest} />;
}

/** KPI tile for dashboards. */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'default',
  onClick,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  onClick?: () => void;
  className?: string;
}) {
  const toneCls = {
    default: 'text-fg',
    primary: 'text-primary',
    success: 'text-success',
    warning: 'text-warning',
    danger: 'text-danger',
  }[tone];
  return (
    <Card
      onClick={onClick}
      className={cn('flex items-start gap-3 p-4', onClick && 'cursor-pointer transition-shadow hover:shadow-md', className)}
      role={onClick ? 'button' : undefined}
    >
      {icon && <div className={cn('rounded-md bg-bg-muted p-2', toneCls)}>{icon}</div>}
      <div className="min-w-0">
        <div className="text-xs text-fg-muted">{label}</div>
        <div className={cn('text-2xl font-bold leading-tight', toneCls)}>{value}</div>
        {hint && <div className="mt-0.5 text-xs text-fg-muted">{hint}</div>}
      </div>
    </Card>
  );
}
