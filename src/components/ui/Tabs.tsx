import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface TabItem<V extends string = string> {
  value: V;
  label: ReactNode;
  icon?: ReactNode;
  /** small count badge */
  count?: number;
  disabled?: boolean;
}

export interface TabsProps<V extends string = string> {
  items: TabItem<V>[];
  value: V;
  onChange: (v: V) => void;
  /** 'underline' (default, page tabs) or 'pills' (segmented control) */
  variant?: 'underline' | 'pills';
  className?: string;
}

/** Controlled tab bar. Render the active panel yourself: {tab === 'x' && <X/>}. */
export function Tabs<V extends string = string>({ items, value, onChange, variant = 'underline', className }: TabsProps<V>) {
  const pills = variant === 'pills';
  return (
    <div
      role="tablist"
      className={cn(
        'scrollbar-thin flex overflow-x-auto',
        pills ? 'inline-flex gap-1 rounded-lg border border-border bg-bg-muted p-1' : 'gap-1 border-b border-border',
        className,
      )}
    >
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            role="tab"
            type="button"
            aria-selected={active}
            disabled={it.disabled}
            onClick={() => onChange(it.value)}
            className={cn(
              'focus-ring inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium transition-colors disabled:opacity-50',
              pills
                ? cn('rounded-md px-3 py-1.5', active ? 'bg-surface text-primary shadow-sm' : 'text-fg-muted hover:text-fg')
                : cn('-mb-px border-b-2 px-3 py-2', active ? 'border-primary text-primary' : 'border-transparent text-fg-muted hover:text-fg'),
            )}
          >
            {it.icon}
            {it.label}
            {it.count !== undefined && (
              <span className={cn('rounded-full px-1.5 text-[10px]', active ? 'bg-primary text-primary-fg' : 'bg-border text-fg-muted')}>{it.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
