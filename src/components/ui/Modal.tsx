import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  /** footer content, usually buttons */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  /** close when clicking backdrop (default true) */
  dismissable?: boolean;
  className?: string;
  children?: ReactNode;
}

const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', full: 'max-w-[96vw]' };

/** Centered dialog rendered in a portal. Alias: Dialog. */
export function Modal({ open, onClose, title, description, footer, size = 'md', dismissable = true, className, children }: ModalProps) {
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="animate-fade-in absolute inset-0 bg-black/40" onClick={dismissable ? onClose : undefined} />
      <div
        className={cn(
          'animate-pop-in relative flex max-h-[92vh] w-full flex-col rounded-t-xl border border-border bg-surface shadow-xl sm:rounded-xl',
          sizes[size],
          className,
        )}
      >
        {(title || description) && (
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              {title && <h2 className="text-base font-semibold text-fg">{title}</h2>}
              {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
            </div>
            <button onClick={onClose} className="focus-ring -mr-1 rounded p-1 text-fg-muted hover:bg-bg-muted" aria-label="Đóng">
              <X size={18} />
            </button>
          </div>
        )}
        <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export const Dialog = Modal;

export interface DrawerProps extends Omit<ModalProps, 'size' | 'dismissable'> {
  side?: 'right' | 'left';
  /** tailwind width class, default 'w-full sm:max-w-md' */
  widthClass?: string;
}

/** Side panel (right by default) rendered in a portal. */
export function Drawer({ open, onClose, title, description, footer, side = 'right', widthClass = 'w-full sm:max-w-md', className, children }: DrawerProps) {
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <div className="animate-fade-in absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        className={cn(
          'absolute top-0 flex h-full flex-col border-border bg-surface shadow-xl',
          side === 'right' ? 'animate-slide-in-right right-0 border-l' : 'left-0 border-r',
          widthClass,
          className,
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
          </div>
          <button onClick={onClose} className="focus-ring rounded p-1 text-fg-muted hover:bg-bg-muted" aria-label="Đóng">
            <X size={18} />
          </button>
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
