import { cn } from '@/lib/cn';
import { HIGHLIGHT_STATUS_LABEL, type HighlightStatus } from '@/features/highlights';

const TONE: Record<HighlightStatus, string> = {
  upcoming: 'bg-gray-100 text-gray-700',
  live: 'bg-red-100 text-red-700',
  awaiting: 'bg-amber-100 text-amber-800',
  published: 'bg-green-100 text-green-700',
};

export function HighlightStatusChip({ status, className }: { status: HighlightStatus; className?: string }) {
  return (
    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium', TONE[status], className)}>
      {HIGHLIGHT_STATUS_LABEL[status]}
    </span>
  );
}
