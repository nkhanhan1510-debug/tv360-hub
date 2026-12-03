import { cn } from '@/lib/cn';

export function HotBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border border-yellow-400 bg-yellow-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-yellow-800',
        className,
      )}
    >
      🔥 HOT
    </span>
  );
}
