import { NavLink } from 'react-router-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useAuth } from '@/auth/AuthContext';
import { NAV } from './nav';

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can } = useAuth();
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} />}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-border bg-surface transition-transform lg:static lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-[11px] font-bold text-white">360</div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-sm font-bold">TV360 Sports</div>
            <div className="text-[11px] text-fg-muted">Content Hub</div>
          </div>
          <button className="rounded p-1 text-fg-muted hover:bg-bg-muted lg:hidden" onClick={onClose} aria-label="Đóng menu">
            <X size={18} />
          </button>
        </div>
        <nav className="scrollbar-thin flex-1 overflow-y-auto py-3">
          {NAV.map((sec, i) => {
            const items = sec.items.filter((it) => !it.action || can(it.action));
            if (!items.length) return null;
            return (
              <div key={i} className="mb-3">
                {sec.title && <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{sec.title}</div>}
                {items.map((it) => (
                  <NavLink
                    key={it.to}
                    to={it.to}
                    end={it.end}
                    onClick={onClose}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 border-l-[3px] px-4 py-2 text-sm transition-colors',
                        isActive
                          ? 'border-primary bg-primary-soft font-semibold text-primary'
                          : 'border-transparent text-fg hover:bg-bg-muted',
                      )
                    }
                  >
                    <it.icon size={18} className="shrink-0" />
                    <span className="truncate">{it.label}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
