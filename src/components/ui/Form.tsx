import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/** Label + control + hint/error wrapper. */
export function Field({
  label,
  hint,
  error,
  required,
  className,
  children,
  htmlFor,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-xs font-medium text-fg">
          {label}
          {required && <span className="ml-0.5 text-primary">*</span>}
        </label>
      )}
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-fg-muted">{hint}</p> : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** class for the outer Field wrapper (only when label/hint/error given) */
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, wrapperClassName, className, id, required, ...rest },
  ref,
) {
  const auto = useId();
  const inputId = id ?? auto;
  const el = (
    <input
      ref={ref}
      id={inputId}
      required={required}
      aria-invalid={!!error}
      className={cn('field', error && 'border-danger focus:border-danger focus:ring-danger/20', className)}
      {...rest}
    />
  );
  if (!label && !hint && !error) return el;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={inputId} className={wrapperClassName}>
      {el}
    </Field>
  );
});

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  wrapperClassName?: string;
  options?: SelectOption[];
  /** adds an empty first option with this label */
  placeholder?: string;
  children?: ReactNode;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, wrapperClassName, className, options, placeholder, children, id, required, ...rest },
  ref,
) {
  const auto = useId();
  const selId = id ?? auto;
  const el = (
    <select
      ref={ref}
      id={selId}
      required={required}
      className={cn('field pr-8', error && 'border-danger', className)}
      {...rest}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options?.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
      {children}
    </select>
  );
  if (!label && !hint && !error) return el;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={selId} className={wrapperClassName}>
      {el}
    </Field>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  wrapperClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, wrapperClassName, className, id, required, rows = 3, ...rest },
  ref,
) {
  const auto = useId();
  const tId = id ?? auto;
  const el = (
    <textarea
      ref={ref}
      id={tId}
      rows={rows}
      required={required}
      className={cn('field h-auto py-2', error && 'border-danger', className)}
      {...rest}
    />
  );
  if (!label && !hint && !error) return el;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={tId} className={wrapperClassName}>
      {el}
    </Field>
  );
});

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: ReactNode;
  description?: ReactNode;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, description, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const cId = id ?? auto;
  return (
    <label htmlFor={cId} className={cn('inline-flex cursor-pointer items-start gap-2 select-none', rest.disabled && 'opacity-60', className)}>
      <input ref={ref} id={cId} type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-[rgb(var(--primary))]" {...rest} />
      {(label || description) && (
        <span className="flex flex-col">
          {label && <span className="text-sm text-fg">{label}</span>}
          {description && <span className="text-xs text-fg-muted">{description}</span>}
        </span>
      )}
    </label>
  );
});

/** On/off switch. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2', disabled && 'opacity-60')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn('focus-ring relative h-5 w-9 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-border')}
      >
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
      {label && <span className="text-sm">{label}</span>}
    </label>
  );
}
