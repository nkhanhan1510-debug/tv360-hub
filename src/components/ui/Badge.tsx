import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export type BadgeVariant = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'outline';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  /** custom hex color (e.g. competition color) — renders tinted background + colored text */
  color?: string;
  /** with `color`: solid background + white text */
  solid?: boolean;
  size?: 'sm' | 'md';
  dot?: boolean;
}

const variants: Record<BadgeVariant, string> = {
  default: 'bg-bg-muted text-fg-muted border-border',
  primary: 'bg-primary-soft text-primary border-primary/20',
  success: 'bg-success-soft text-success border-success/20',
  warning: 'bg-warning-soft text-[rgb(180,83,9)] dark:text-warning border-warning/30',
  danger: 'bg-danger-soft text-danger border-danger/20 font-semibold',
  info: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-900',
  outline: 'bg-transparent text-fg border-border',
};

export function Badge({ variant = 'default', color, solid, size = 'sm', dot, className, style, children, ...rest }: BadgeProps) {
  const custom = color
    ? solid
      ? { backgroundColor: color, color: '#fff', borderColor: color }
      : { backgroundColor: color + '1A', color, borderColor: color + '40' }
    : undefined;
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 truncate whitespace-nowrap rounded-full border font-medium',
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
        !color && variants[variant],
        className,
      )}
      style={{ ...custom, ...style }}
      {...rest}
    >
      {dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />}
      {children}
    </span>
  );
}
