import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ID, Participant } from '@/types';
import { norm } from '../lib/pure';

/** Toggleable chips for multi-select (channels, platforms, staff…). */
export function ChipMulti({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  options: { value: ID; label: string; color?: string }[];
  value: ID[];
  onChange: (v: ID[]) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      {label && <span className="text-xs font-medium">{label}</span>}
      <div className="flex flex-wrap gap-1.5">
        {options.length === 0 && <span className="text-xs text-fg-muted">Chưa có dữ liệu</span>}
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              disabled={disabled}
              onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
              className={cn(
                'focus-ring rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-50',
                on ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-surface text-fg-muted hover:text-fg',
              )}
            >
              {o.color && <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: o.color }} />}
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Text input with autocomplete from participants; offers "Tạo mới" when no exact match. */
export function ParticipantInput({
  label,
  value,
  onChange,
  participants,
  placeholder,
  error,
}: {
  label: string;
  /** typed name */
  value: string;
  onChange: (name: string, participantId: ID | null) => void;
  participants: Participant[];
  placeholder?: string;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const n = norm(value);
  const exact = participants.find((p) => norm(p.name) === n || (p.shortName && norm(p.shortName) === n));
  const list = useMemo(
    () => participants.filter((p) => !n || norm(p.name).includes(n) || norm(p.shortName ?? '').includes(n)).slice(0, 8),
    [participants, n],
  );
  return (
    <div className="relative flex flex-col gap-1">
      <label className="text-xs font-medium">{label}</label>
      <input
        className={cn('field', error && 'border-danger')}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value;
          const ex = participants.find((p) => norm(p.name) === norm(v));
          onChange(v, ex?.id ?? null);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {value && !exact && <span className="text-[11px] text-warning">Chưa có trong danh mục — sẽ tạo mới khi lưu</span>}
      {error && <span className="text-xs text-danger">{error}</span>}
      {open && (list.length > 0 || (value && !exact)) && (
        <div className="absolute top-full z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-border bg-surface py-1 shadow-lg">
          {list.map((p) => (
            <button
              key={p.id}
              type="button"
              className="block w-full px-3 py-1.5 text-left text-sm hover:bg-bg-muted"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(p.name, p.id);
                setOpen(false);
              }}
            >
              {p.name}
              {p.shortName && <span className="ml-1 text-xs text-fg-muted">({p.shortName})</span>}
            </button>
          ))}
          {value && !exact && (
            <button
              type="button"
              className="flex w-full items-center gap-1 px-3 py-1.5 text-left text-sm text-primary hover:bg-bg-muted"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(value.trim(), null);
                setOpen(false);
              }}
            >
              <Plus size={14} /> Tạo mới "{value.trim()}"
            </button>
          )}
        </div>
      )}
    </div>
  );
}
