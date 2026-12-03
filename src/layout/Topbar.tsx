import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, FlaskConical, LogOut, Menu as MenuIcon, Moon, Search, Settings, Sun, CalendarCheck } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useCollection } from '@/data/store';
import { StaffAvatar } from '@/components/shared';
import { Badge, Menu } from '@/components/ui';
import { SYSTEM_ROLE_LABEL } from '@/types';
import { useTheme } from './theme';

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const { currentStaff, logout, mode } = useAuth();
  const navigate = useNavigate();
  const [theme, , toggleTheme] = useTheme();
  const [q, setQ] = useState('');
  const unread = useCollection('notifications').filter((n) => n.recipientId === currentStaff?.id && !n.isRead).length;

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim()) navigate(`/matches?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-surface/95 px-3 backdrop-blur sm:px-4">
      <button className="rounded p-2 text-fg-muted hover:bg-bg-muted lg:hidden" onClick={onMenu} aria-label="Mở menu">
        <MenuIcon size={20} />
      </button>
      <form onSubmit={submitSearch} className="relative max-w-md flex-1">
        <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm trận, đội, giải…" className="field pl-8" aria-label="Tìm kiếm" />
      </form>
      <div className="flex-1" />
      {mode === 'local' && (
        <Badge variant="warning" className="hidden sm:inline-flex">
          <FlaskConical size={12} /> Chế độ demo
        </Badge>
      )}
      <button onClick={toggleTheme} className="rounded p-2 text-fg-muted hover:bg-bg-muted" aria-label="Đổi giao diện sáng/tối" title="Sáng / Tối">
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <Link to="/notifications" className="relative rounded p-2 text-fg-muted hover:bg-bg-muted" aria-label="Thông báo">
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Link>
      <Menu
        trigger={
          <button className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-bg-muted">
            <StaffAvatar staff={currentStaff} size="sm" />
            <span className="hidden text-left leading-tight sm:block">
              <span className="block text-sm font-medium">{currentStaff?.displayName}</span>
              <span className="block text-[11px] text-fg-muted">{currentStaff ? SYSTEM_ROLE_LABEL[currentStaff.systemRole] : ''}</span>
            </span>
            <ChevronDown size={14} className="text-fg-muted" />
          </button>
        }
        items={[
          { label: 'Lịch của tôi', icon: <CalendarCheck size={15} />, onClick: () => navigate('/my') },
          { label: 'Cài đặt', icon: <Settings size={15} />, onClick: () => navigate('/settings') },
          'divider',
          { label: mode === 'local' ? 'Đổi người dùng' : 'Đăng xuất', icon: <LogOut size={15} />, onClick: () => void logout(), danger: true },
        ]}
      />
    </header>
  );
}
