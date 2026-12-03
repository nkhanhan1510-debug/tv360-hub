import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Compact multi-select dropdown used in the filter bar. */
export function MultiFilter({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: { value: string; label: string; color?: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.filter((o) => value.includes(o.value));
  const text = selected.length === 0 ? 'Tất cả' : selected.length <= 2 ? selected.map((s) => s.label).join(', ') : `${selected.length} đã chọn`;
  return (
    <div className={cn('relative flex flex-col gap-1', className)}>
      <span className="text-xs font-medium text-fg-muted">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn('field flex items-center justify-between gap-1 text-left', value.length > 0 && 'border-primary/50 text-primary')}
      >
        <span className="truncate">{text}</span>
        {value.length > 0 ? (
          <X
            size={14}
            className="shrink-0"
            onClick={(e) => {
              e.stopPropagation();
              onChange([]);
            }}
          />
        ) : (
          <ChevronDown size={14} className="shrink-0 text-fg-muted" />
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="animate-pop-in absolute top-full z-40 mt-1 max-h-72 min-w-full overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-lg">
            {options.length === 0 && <div className="px-3 py-2 text-xs text-fg-muted">Không có lựa chọn</div>}
            {options.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 whitespace-nowrap px-3 py-1.5 text-sm hover:bg-bg-muted">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[rgb(var(--primary))]"
                  checked={value.includes(o.value)}
                  onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((x) => x !== o.value))}
                />
                {o.color && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: o.color }} />}
                {o.label}
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
