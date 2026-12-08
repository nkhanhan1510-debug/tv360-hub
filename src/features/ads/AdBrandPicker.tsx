import type { AdBrand, ID } from '@/types';
import { cn } from '@/lib/cn';

export interface AdBrandPickerProps {
  brands: readonly AdBrand[];
  value: readonly ID[];
  onChange: (ids: ID[]) => void;
  disabled?: boolean;
  className?: string;
}

/** Multi-select of active brands (already-selected inactive brands stay visible so they can be removed). */
export function AdBrandPicker({ brands, value, onChange, disabled, className }: AdBrandPickerProps) {
  const selected = new Set(value);
  const options = brands.filter((b) => b.isActive || selected.has(b.id));
  const toggle = (id: ID) => onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);
  if (!options.length) return <span className="text-xs text-fg-muted">Chưa có nhãn hàng</span>;
  return (
    <div role="group" aria-label="Nhãn hàng quảng cáo" className={cn('flex flex-wrap gap-1', className)}>
      {options.map((b) => {
        const on = selected.has(b.id);
        return (
          <button
            key={b.id}
            type="button"
            role="checkbox"
            aria-checked={on}
            disabled={disabled}
            onClick={() => toggle(b.id)}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60',
              on ? 'border-primary bg-primary text-white' : 'border-border bg-bg text-fg hover:bg-bg-muted',
            )}
          >
            {b.name}
          </button>
        );
      })}
    </div>
  );
}
