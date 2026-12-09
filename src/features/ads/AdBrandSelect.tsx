import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AdBrand, ID } from '@/types';
import { cn } from '@/lib/cn';

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

/** Active brands + already-selected inactive ones (so they can be removed), selected first, then catalog order. */
export function brandOptions(brands: readonly AdBrand[], value: readonly ID[]): AdBrand[] {
  const selected = new Set(value);
  return brands
    .filter((b) => b.isActive || selected.has(b.id))
    .map((b, i) => ({ b, i }))
    .sort((x, y) => Number(selected.has(y.b.id)) - Number(selected.has(x.b.id)) || x.i - y.i)
    .map(({ b }) => b);
}

export interface AdBrandListProps {
  brands: readonly AdBrand[];
  value: readonly ID[];
  onChange: (ids: ID[]) => void;
  disabled?: boolean;
  /** "Quản lý nhãn hàng…" link (admin/manager). */
  manageHref?: string;
  autoFocus?: boolean;
  className?: string;
}

/** Searchable checkbox list of brands. Used inside the dropdown and in the bulk-assign modal. */
export function AdBrandList({ brands, value, onChange, disabled, manageHref, autoFocus, className }: AdBrandListProps) {
  const [q, setQ] = useState('');
  // Keep the order stable while the list is open (re-sorting on each tick makes rows jump under the cursor).
  const [order] = useState(() => brandOptions(brands, value).map((b) => b.id));
  const selected = new Set(value);
  const byId = new Map(brands.map((b) => [b.id, b]));
  const options = [
    ...order.map((id) => byId.get(id)).filter((b): b is AdBrand => !!b),
    ...brandOptions(brands, value).filter((b) => !order.includes(b.id)),
  ];
  const needle = fold(q);
  const shown = needle ? options.filter((b) => fold(b.name).includes(needle)) : options;
  const toggle = (id: ID) => onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {options.length > 5 && (
        <input
          type="search"
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm nhãn hàng…"
          aria-label="Tìm nhãn hàng"
          className="field h-8 text-xs"
        />
      )}
      <div role="group" aria-label="Nhãn hàng quảng cáo" className="max-h-64 overflow-y-auto">
        {!options.length && <p className="px-2 py-1.5 text-xs text-fg-muted">Chưa có nhãn hàng</p>}
        {!!options.length && !shown.length && <p className="px-2 py-1.5 text-xs text-fg-muted">Không tìm thấy</p>}
        {shown.map((b) => {
          const on = selected.has(b.id);
          return (
            <label
              key={b.id}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-bg-muted',
                disabled && 'cursor-not-allowed opacity-60',
              )}
            >
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={on} disabled={disabled} onChange={() => toggle(b.id)} />
              <span className="flex-1 truncate">{b.name}</span>
              {!b.isActive && <span className="text-[10px] text-fg-muted">ngừng dùng</span>}
              {!b.tvcUrl && <span title="Chưa có link TVC" className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />}
            </label>
          );
        })}
      </div>
      {(value.length > 0 || manageHref) && (
        <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5 text-xs">
          {value.length > 0 ? (
            <button type="button" disabled={disabled} onClick={() => onChange([])} className="text-fg-muted hover:text-danger disabled:opacity-60">
              Bỏ chọn tất cả
            </button>
          ) : (
            <span />
          )}
          {manageHref && (
            <a href={manageHref} className="text-primary hover:underline">
              Quản lý nhãn hàng…
            </a>
          )}
        </div>
      )}
    </div>
  );
}

export interface AdBrandSelectProps extends Omit<AdBrandListProps, 'autoFocus' | 'className'> {
  className?: string;
  /** Text when nothing is selected. */
  placeholder?: string;
}

/** Compact dropdown (like the assignee select): trigger shows a summary, click opens a searchable checklist. */
export function AdBrandSelect({ brands, value, onChange, disabled, manageHref, className, placeholder = 'Chọn QC' }: AdBrandSelectProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const names = useMemo(() => {
    const byId = new Map(brands.map((b) => [b.id, b.name]));
    return value.map((id) => byId.get(id)).filter((n): n is string => !!n);
  }, [brands, value]);
  const summary = !names.length ? placeholder : names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`;

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const width = 240;
    const up = window.innerHeight - r.bottom < 300 && r.top > 300;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: up ? r.top - 4 : r.bottom + 4, up });
  }, []);

  // Re-anchor after every change: ticking a brand can resize the row and move the trigger.
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place, value]);

  useEffect(() => {
    if (!open || !btn.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => place());
    ro.observe(btn.current);
    if (btn.current.offsetParent) ro.observe(btn.current.offsetParent);
    return () => ro.disconnect();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || btn.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    const onScroll = (e: Event) => {
      if (panel.current?.contains(e.target as Node)) return;
      place();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={names.join(', ') || undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={cn(
          'field flex h-8 w-full min-w-[120px] max-w-[200px] items-center justify-between gap-1 px-2 text-left text-xs disabled:cursor-not-allowed disabled:opacity-60',
          className,
        )}
      >
        <span className={cn('truncate', !names.length && 'text-fg-muted')}>{summary}</span>
        <svg aria-hidden viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0 text-fg-muted" fill="currentColor">
          <path d="M5.5 7.5 10 12l4.5-4.5z" />
        </svg>
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panel}
            id={panelId}
            role="dialog"
            aria-label="Chọn nhãn hàng quảng cáo"
            onClick={(e) => e.stopPropagation()}
            style={{ left: pos.left, top: pos.top, transform: pos.up ? 'translateY(-100%)' : undefined }}
            className="fixed z-50 w-60 rounded-lg border border-border bg-surface p-2 text-fg shadow-lg"
          >
            <AdBrandList brands={brands} value={value} onChange={onChange} disabled={disabled} manageHref={manageHref} autoFocus />
          </div>,
          document.body,
        )}
    </>
  );
}
