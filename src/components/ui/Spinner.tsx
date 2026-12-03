import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cn('animate-spin text-current', className)} aria-label="Đang tải" />;
}

/** Full-area centered spinner with optional label. */
export function PageSpinner({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <div className="flex h-full min-h-[200px] w-full items-center justify-center gap-2 text-fg-muted">
      <Spinner className="text-primary" /> {label}
    </div>
  );
}

/** Loading skeleton block. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-border/60', className)} />;
}
