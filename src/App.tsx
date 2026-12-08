import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { RequireRole } from '@/auth/RequireRole';
import LoginPage from '@/auth/LoginPage';
import { ConfirmProvider } from '@/components/ui/ConfirmDialog';
import { ToastProvider } from '@/components/ui/Toast';
import { PageSpinner } from '@/components/ui/Spinner';
import { initData, useDbStore } from '@/data';
import { AppLayout } from '@/layout/AppLayout';

const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage'));
const MySchedulePage = lazy(() => import('@/pages/my/MySchedulePage'));
const MatchesPage = lazy(() => import('@/pages/matches/MatchesPage'));
const ImportPage = lazy(() => import('@/pages/matches/ImportPage'));
const PostersPage = lazy(() => import('@/pages/posters/PostersPage'));
const NewslettersPage = lazy(() => import('@/pages/newsletters/NewslettersPage'));
const BoardPage = lazy(() => import('@/pages/board/BoardPage'));
const BusyPage = lazy(() => import('@/pages/busy/BusyPage'));
const CompetitionsPage = lazy(() => import('@/pages/competitions/CompetitionsPage'));
const CompetitionDetailPage = lazy(() => import('@/pages/competitions/CompetitionDetailPage'));
const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage'));
const NotificationsPage = lazy(() => import('@/pages/notifications/NotificationsPage'));
const ActivityPage = lazy(() => import('@/pages/notifications/ActivityPage'));
const CatalogPage = lazy(() => import('@/pages/admin/CatalogPage'));
const StaffPage = lazy(() => import('@/pages/admin/StaffPage'));
const ProductsPage = lazy(() => import('@/pages/products/ProductsPage'));
const SettingsPage = lazy(() => import('@/pages/settings/SettingsPage'));

export function AppRoutes() {
  const ready = useDbStore((s) => s.ready);
  const error = useDbStore((s) => s.error);
  const { currentStaff, loading } = useAuth();

  if (error)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <div className="text-lg font-semibold text-danger">Không tải được dữ liệu</div>
        <div className="text-sm text-fg-muted">{error}</div>
      </div>
    );
  if (!ready || loading) return <PageSpinner label="Đang tải dữ liệu…" />;
  if (!currentStaff) return <LoginPage />;

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="my" element={<MySchedulePage />} />
        <Route path="matches" element={<MatchesPage />} />
        <Route
          path="matches/import"
          element={
            <RequireRole action="import">
              <ImportPage />
            </RequireRole>
          }
        />
        <Route path="posters" element={<PostersPage />} />
        <Route path="newsletters" element={<NewslettersPage />} />
        <Route path="board" element={<BoardPage />} />
        <Route path="busy" element={<BusyPage />} />
        {/* Removed tabs: keep old bookmarks/links working */}
        <Route path="tasks" element={<Navigate to="/" replace />} />
        <Route path="publishing" element={<Navigate to="/" replace />} />
        <Route path="competitions" element={<CompetitionsPage />} />
        <Route path="competitions/:id" element={<CompetitionDetailPage />} />
        <Route
          path="reports"
          element={
            <RequireRole action="viewReports">
              <ReportsPage />
            </RequireRole>
          }
        />
        <Route path="products" element={<ProductsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route
          path="admin/catalog"
          element={
            <RequireRole action="manageAdBrands">
              <CatalogPage />
            </RequireRole>
          }
        />
        <Route
          path="admin/staff"
          element={
            <RequireRole action="manageStaff">
              <StaffPage />
            </RequireRole>
          }
        />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  useEffect(() => {
    void initData();
  }, []);
  return (
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <Suspense fallback={<PageSpinner />}>
              <AppRoutes />
            </Suspense>
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
