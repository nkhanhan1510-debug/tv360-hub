import { Newspaper } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatVN } from '@/lib/time';
import type { NewsletterType } from '@/types';
import { TASK_LABEL } from '@/pages/newsletters/lib';
import type { BoardNewsletterItem } from './boardNewsletters';

const DEFAULT_COLOR = '#0284C7';

/** Newsletter card of the board grid: time, "Bản tin" tag, type/title and this person's roles. */
export function NewsletterChip({ item, type, onClick, className }: { item: BoardNewsletterItem; type?: NewsletterType; onClick?: () => void; className?: string }) {
  const n = item.newsletter;
  const color = type?.color || DEFAULT_COLOR;
  const session = n.time < '12:00' ? 'Sáng' : 'Chiều';
  const name = n.title || type?.name || `Bản tin ${session.toLowerCase()}`;
  const roles = item.kinds.map((k) => TASK_LABEL[k]).join(', ');
  return (
    <div
      data-testid="board-newsletter"
      onClick={onClick}
      className={cn(
        'min-w-0 rounded border border-border border-l-4 bg-sky-50 px-1.5 py-1 text-left text-[11px] leading-tight shadow-sm dark:bg-sky-950/40',
        onClick && 'cursor-pointer hover:bg-sky-100 dark:hover:bg-sky-900/40',
        className,
      )}
      style={{ borderLeftColor: color }}
      title={`Bản tin ${session} · ${n.time} ${formatVN(item.at, 'dd/MM')} · ${name}${roles ? ` · ${roles}` : ''}`}
    >
      <div className="flex items-center gap-1">
        <span className="font-semibold tabular-nums">{n.time}</span>
        <span className="inline-flex items-center gap-0.5 truncate rounded px-1 text-[10px] font-medium text-white" style={{ backgroundColor: color }}>
          <Newspaper size={9} className="shrink-0" /> Bản tin
        </span>
        <span className="ml-auto shrink-0 text-[9px] text-fg-muted">{session}</span>
      </div>
      <div className="truncate">{name}</div>
      {roles && <div className="truncate text-[10px] text-fg-muted">{roles}</div>}
    </div>
  );
}
