import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, TriangleAlert, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { onPersistError } from '@/data/store';

export type ToastKind = 'success' | 'error' | 'warning' | 'info';
interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
}

export interface ToastApi {
  show: (t: { kind?: ToastKind; title: string; description?: string; durationMs?: number }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const Ctx = createContext<ToastApi | null>(null);
let seq = 0;

const icons = { success: CheckCircle2, error: XCircle, warning: TriangleAlert, info: Info };
const tones = { success: 'text-success', error: 'text-danger', warning: 'text-warning', info: 'text-blue-500' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = (id: number) => setItems((s) => s.filter((t) => t.id !== id));

  const show = useCallback<ToastApi['show']>(({ kind = 'info', title, description, durationMs }) => {
    const id = ++seq;
    setItems((s) => [...s.slice(-4), { id, kind, title, description }]);
    setTimeout(() => dismiss(id), durationMs ?? (kind === 'error' ? 6000 : 3500));
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (title, description) => show({ kind: 'success', title, description }),
      error: (title, description) => show({ kind: 'error', title, description }),
      warning: (title, description) => show({ kind: 'warning', title, description }),
      info: (title, description) => show({ kind: 'info', title, description }),
    }),
    [show],
  );

  useEffect(() => {
    const off = onPersistError((msg) => api.error(msg));
    return () => void off();
  }, [api]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
        {items.map((t) => {
          const Icon = icons[t.kind];
          return (
            <div key={t.id} className="animate-pop-in pointer-events-auto flex items-start gap-3 rounded-lg border border-border bg-surface p-3 shadow-lg">
              <Icon size={18} className={cn('mt-0.5 shrink-0', tones[t.kind])} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{t.title}</div>
                {t.description && <div className="mt-0.5 text-xs text-fg-muted">{t.description}</div>}
              </div>
              <button className="text-fg-muted hover:text-fg" onClick={() => dismiss(t.id)} aria-label="Đóng">
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}

/** const toast = useToast(); toast.success('Đã lưu'); toast.error('Lỗi', 'chi tiết') */
export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useToast must be used inside <ToastProvider>');
  return c;
}
