import { useEffect } from 'react';
import { useAuth } from '@/auth';
import { readSyncConfig, SYNC_INTERVAL_MS } from './syncConfig';

/** Admin/manager clients only: sync on mount and every 5 min while the tab is visible. No-op without VITE_SCHEDULE_SHEET_ID. */
export function useScheduleSync(): void {
  const { isManager, currentStaff } = useAuth();
  const enabled = isManager && !!currentStaff && !!readSyncConfig().sheetId;
  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      if (document.visibilityState === 'visible') void import('./runSync').then((m) => m.runScheduleSync());
    };
    tick();
    const id = setInterval(tick, SYNC_INTERVAL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [enabled]);
}
