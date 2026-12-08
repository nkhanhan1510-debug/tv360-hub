import { cn } from '@/lib/cn';

/** Vivid "ĐỘC QUYỀN" badge for exclusive-rights matches. */
export function ExclusiveBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full border border-fuchsia-700 bg-fuchsia-600 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white',
        className,
      )}
    >
      ĐỘC QUYỀN
    </span>
  );
}
