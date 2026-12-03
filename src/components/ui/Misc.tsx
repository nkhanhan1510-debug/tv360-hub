import { useState, type ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '@/lib/cn';

export function EmptyState({
  icon,
  title = 'Chưa có dữ liệu',
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border px-6 py-10 text-center', className)}>
      <div className="text-fg-muted">{icon ?? <Inbox size={32} strokeWidth={1.5} />}</div>
      <div className="text-sm font-medium">{title}</div>
      {description && <div className="max-w-sm text-xs text-fg-muted">{description}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Simple hover tooltip (CSS only). */
export function Tooltip({
  content,
  side = 'top',
  className,
  children,
}: {
  content: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  children: ReactNode;
}) {
  const [show, setShow] = useState(false);
  if (content === null || content === undefined || content === '') return <>{children}</>;
  const pos = {
    top: 'bottom-full left-1/2 -translate-x-1/2 mb-1.5',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-1.5',
    left: 'right-full top-1/2 -translate-y-1/2 mr-1.5',
    right: 'left-full top-1/2 -translate-y-1/2 ml-1.5',
  }[side];
  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
      onFocus={() => setShow(true)}
      onBlur={() => setShow(false)}
    >
      {children}
      {show && (
        <span role="tooltip" className={cn('pointer-events-none absolute z-[70] w-max max-w-xs rounded-md bg-gray-900 px-2 py-1 text-xs text-white shadow-lg', pos)}>
          {content}
        </span>
      )}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** extra content below title row (e.g. tabs/filters) */
  children?: ReactNode;
}) {
  return (
    <div className={cn('mb-4 flex flex-col gap-3', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-fg">{title}</h1>
          {description && <p className="mt-0.5 text-sm text-fg-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** Dropdown menu (click to open). */
export function Menu({
  trigger,
  items,
  align = 'right',
}: {
  trigger: ReactNode;
  items: ({ label: ReactNode; icon?: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean } | 'divider')[];
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-block">
      <div onClick={() => setOpen((o) => !o)}>{trigger}</div>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className={cn('animate-pop-in absolute z-50 mt-1 min-w-[180px] rounded-lg border border-border bg-surface py-1 shadow-lg', align === 'right' ? 'right-0' : 'left-0')}>
            {items.map((it, i) =>
              it === 'divider' ? (
                <div key={i} className="my-1 border-t border-border" />
              ) : (
                <button
                  key={i}
                  disabled={it.disabled}
                  onClick={() => {
                    setOpen(false);
                    it.onClick();
                  }}
                  className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-bg-muted disabled:opacity-50', it.danger && 'text-danger')}
                >
                  {it.icon}
                  {it.label}
                </button>
              ),
            )}
          </div>
        </>
      )}
    </div>
  );
}
