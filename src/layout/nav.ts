import {
  Activity,
  BarChart3,
  Bell,
  CalendarCheck,
  CalendarDays,
  CalendarOff,
  LayoutDashboard,
  LayoutGrid,
  Image,
  Newspaper,
  Package,
  Settings,
  Trophy,
  Users,
  Database,
  type LucideIcon,
} from 'lucide-react';
import type { Action } from '@/auth/permissions';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** hide unless user can do this action */
  action?: Action;
  /** extra matching prefixes for active state */
  end?: boolean;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export const NAV: NavSection[] = [
  {
    items: [
      { to: '/', label: 'Tổng quan', icon: LayoutDashboard, end: true },
      { to: '/my', label: 'Lịch của tôi', icon: CalendarCheck },
      { to: '/matches', label: 'Lịch thi đấu', icon: CalendarDays },
      { to: '/posters', label: 'Poster', icon: Image },
      { to: '/newsletters', label: 'Bản tin', icon: Newspaper },
      { to: '/products', label: 'Sản phẩm', icon: Package },
      { to: '/board', label: 'Bảng phân công', icon: LayoutGrid },
      { to: '/busy', label: 'Lịch bận', icon: CalendarOff },
      { to: '/competitions', label: 'Giải đấu & Bộ nhận diện', icon: Trophy },
      { to: '/reports', label: 'Báo cáo', icon: BarChart3, action: 'viewReports' },
      { to: '/notifications', label: 'Thông báo', icon: Bell },
      { to: '/activity', label: 'Lịch sử hoạt động', icon: Activity },
    ],
  },
  {
    title: 'Quản trị',
    items: [
      { to: '/admin/catalog', label: 'Quản trị danh mục', icon: Database, action: 'manageAdBrands' },
      { to: '/admin/staff', label: 'Thành viên', icon: Users, action: 'manageStaff' },
      { to: '/settings', label: 'Cài đặt', icon: Settings },
    ],
  },
];
