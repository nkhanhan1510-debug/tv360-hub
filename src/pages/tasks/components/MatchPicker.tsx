import { useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Field } from '@/components/ui';
import { normalizeVN } from '@/components/shared';
import { useCollection, useLookup } from '@/data';
import { formatVN } from '@/lib/time';
import { cn } from '@/lib/cn';
import type { ID, Match } from '@/types';
import { MatchTitle } from '@/features/teamLogos';

export function matchLabel(m: Match, compShort?: string) {
  return `${compShort ? compShort + ' · ' : ''}${m.title} · ${formatVN(m.startAt, 'HH:mm dd/MM')}`;
}

/** Searchable match select. Upcoming matches first. */
export function MatchPicker({
  value,
  onChange,
  label = 'Trận / sự kiện',
  placeholder = 'Tìm trận theo tên, giải, ngày…',
  disabled,
  allowEmpty = true,
  className,
}: {
  value: ID | null | undefined;
  onChange: (id: ID | null) => void;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  allowEmpty?: boolean;
  className?: string;
}) {
  const matches = useCollection('matches');
  const comps = useLookup('competitions');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const selected = value ? matches.find((m) => m.id === value) : undefined;

  const options = useMemo(() => {
    const now = Date.now() - 6 * 3600_000;
    const nq = normalizeVN(q.trim());
    return matches
      .filter((m) => {
        if (!nq) return true;
        const c = comps.get(m.competitionId);
        return normalizeVN(`${m.title} ${c?.shortName ?? ''} ${c?.name ?? ''} ${formatVN(m.startAt, 'dd/MM/yyyy HH:mm')}`).includes(nq);
      })
      .sort((a, b) => {
        const ta = new Date(a.startAt).getTime();
        const tb = new Date(b.startAt).getTime();
        const fa = ta >= now;
        const fb = tb >= now;
        if (fa !== fb) return fa ? -1 : 1;
        return fa ? ta - tb : tb - ta;
      })
      .slice(0, 60);
  }, [matches, comps, q]);

  return (
    <Field label={label} className={cn('relative', className)}>
      <div className="relative">
        <input
          className="field pr-14"
          disabled={disabled}
          placeholder={selected ? '' : placeholder}
          value={open ? q : selected ? matchLabel(selected, comps.get(selected.competitionId)?.shortName) : ''}
          onFocus={() => {
            setQ('');
            setOpen(true);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1 text-fg-muted">
          {selected && allowEmpty && !disabled && (
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onChange(null)} aria-label="Bỏ chọn trận" className="hover:text-fg">
              <X size={14} />
            </button>
          )}
          <ChevronDown size={14} />
        </div>
      </div>
      {open && !disabled && (
        <div className="scrollbar-thin absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-lg">
          {allowEmpty && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              className="block w-full px-3 py-1.5 text-left text-sm text-fg-muted hover:bg-bg-muted"
            >
              — Không gắn trận —
            </button>
          )}
          {options.length === 0 && <div className="px-3 py-2 text-sm text-fg-muted">Không tìm thấy trận phù hợp</div>}
          {options.map((m) => {
            const c = comps.get(m.competitionId);
            return (
              <button
                key={m.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(m.id);
                  setOpen(false);
                }}
                className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-bg-muted', m.id === value && 'bg-primary-soft')}
              >
                <span className="h-3 w-1 shrink-0 rounded" style={{ backgroundColor: c?.primaryColor ?? '#999' }} />
                <span className="w-10 shrink-0 text-xs font-semibold text-fg-muted">{c?.shortName}</span>
                <MatchTitle match={m} size="xs" className="flex-1" />
                <span className="shrink-0 text-xs text-fg-muted">{formatVN(m.startAt, 'HH:mm dd/MM')}</span>
              </button>
            );
          })}
        </div>
      )}
    </Field>
  );
}
