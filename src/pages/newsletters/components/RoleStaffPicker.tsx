import { useState } from 'react';
import { AlertTriangle, Plus, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { NewsletterTask, NewsletterTaskKind } from '@/types';
import { MAX_STAFF_PER_TASK, setRoleStaff, tasksOfKind } from '../lib';

export interface StaffOption {
  id: string;
  name: string;
}

export interface RoleStaffPickerProps {
  newsletterId: string;
  kind: NewsletterTaskKind;
  /** All task rows of this newsletter. */
  tasks: readonly NewsletterTask[] | undefined;
  /** Main newsletter staff: always shown as checkboxes. */
  core: readonly StaffOption[];
  /** Every selectable (active) staff member. */
  all: readonly StaffOption[];
  /** Warning text per task row id. */
  warnings?: ReadonlyMap<string, string>;
  /** Shown in aria-labels, e.g. "Viết – 07:00 thứ Hai 2026-12-14". */
  label: string;
  missing?: boolean;
  disabled?: boolean;
}

function Warn({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <span title={text} role="img" aria-label={`Cảnh báo: ${text}`} className="shrink-0 text-warning">
      <AlertTriangle size={12} />
    </span>
  );
}

/** Checkboxes for the main newsletter staff + "Thêm" for anyone else. Max 3 people per role. */
export function RoleStaffPicker({ newsletterId, kind, tasks, core, all, warnings, label, missing, disabled }: RoleStaffPickerProps) {
  const [adding, setAdding] = useState(false);
  const rows = tasksOfKind(tasks, kind).filter((t) => t.staffId);
  const rowOf = new Map(rows.map((t) => [t.staffId as string, t]));
  const full = rows.length >= MAX_STAFF_PER_TASK;
  const coreIds = new Set(core.map((c) => c.id));
  const nameOf = new Map(all.map((s) => [s.id, s.name]));
  const others = rows.filter((t) => !coreIds.has(t.staffId as string));
  const addable = all.filter((s) => !coreIds.has(s.id) && !rowOf.has(s.id));
  const toggle = (id: string, on: boolean) => setRoleStaff(newsletterId, kind, id, on, tasks);

  return (
    <div className={cn('flex min-w-[130px] flex-col gap-0.5 rounded px-1 py-0.5 text-xs', missing && 'bg-red-50 ring-1 ring-danger/60 dark:bg-red-950/30')}>
      {core.map((c) => {
        const row = rowOf.get(c.id);
        const on = !!row;
        return (
          <label key={c.id} className={cn('flex items-center gap-1.5', disabled || (!on && full) ? 'cursor-not-allowed opacity-60' : 'cursor-pointer')}>
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-primary"
              checked={on}
              disabled={disabled || (!on && full)}
              onChange={(e) => toggle(c.id, e.target.checked)}
              aria-label={`${c.name} – ${label}`}
            />
            <span className={cn('truncate', on && 'font-medium')}>{c.name}</span>
            {row && <Warn text={warnings?.get(row.id)} />}
          </label>
        );
      })}
      {others.map((t) => (
        <span key={t.id} className="flex items-center gap-1.5">
          <input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked disabled={disabled} onChange={() => toggle(t.staffId as string, false)} aria-label={`${nameOf.get(t.staffId as string) ?? '?'} – ${label}`} />
          <span className="truncate font-medium">{nameOf.get(t.staffId as string) ?? 'Nhân sự đã nghỉ'}</span>
          <Warn text={warnings?.get(t.id)} />
        </span>
      ))}
      {!disabled && !full && addable.length > 0 &&
        (adding ? (
          <span className="flex items-center gap-1">
            <select
              autoFocus
              aria-label={`Thêm người – ${label}`}
              className="field h-6 w-full px-1 text-xs"
              value=""
              onChange={(e) => {
                if (e.target.value) toggle(e.target.value, true);
                setAdding(false);
              }}
              onBlur={() => setAdding(false)}
            >
              <option value="">— Chọn người —</option>
              {addable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button type="button" aria-label="Huỷ" onMouseDown={(e) => e.preventDefault()} onClick={() => setAdding(false)} className="rounded p-0.5 text-fg-muted hover:text-danger">
              <X size={12} />
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex w-fit items-center gap-0.5 text-primary hover:underline" aria-label={`Thêm người khác – ${label}`}>
            <Plus size={11} /> Thêm
          </button>
        ))}
      {missing && <span className="text-[10px] font-medium text-danger">Thiếu</span>}
    </div>
  );
}
