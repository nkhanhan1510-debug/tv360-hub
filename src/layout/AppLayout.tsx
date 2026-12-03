import { Suspense, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { PageSpinner } from '@/components/ui/Spinner';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { useAuth } from '@/auth';
import { useReminders } from '@/features/reminders';
import { useScheduleSync } from '@/features/scheduleSync/useScheduleSync';

export function AppLayout() {
  const [open, setOpen] = useState(false);
  const { currentStaff } = useAuth();
  useReminders(currentStaff?.id);
  useScheduleSync();
  return (
    <div className="flex h-full">
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenu={() => setOpen(true)} />
        <main className="scrollbar-thin flex-1 overflow-y-auto p-3 sm:p-5">
          <Suspense fallback={<PageSpinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
