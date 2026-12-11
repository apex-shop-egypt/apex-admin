import { Route, Routes } from 'react-router-dom';
import { AdminProtectedRoute } from '@/components/AdminProtectedRoute';
import { AdminShellLayout } from '@/components/AdminShellLayout';
import { AdminActivityLogsPage } from '@/pages/AdminActivityLogsPage';
import { AdminAnalyticsPage } from '@/pages/AdminAnalyticsPage';
import { AdminCouponsPage } from '@/pages/AdminCouponsPage';
import { AdminCustomersPage } from '@/pages/AdminCustomersPage';
import { AdminInventoryPage } from '@/pages/AdminInventoryPage';
import { AdminLoginPage } from '@/pages/AdminLoginPage';
import { AdminOffersPage } from '@/pages/AdminOffersPage';
import { AdminOrdersPage } from '@/pages/AdminOrdersPage';
import { AdminOverviewPage } from '@/pages/AdminOverviewPage';
import { AdminProductsPage } from '@/pages/AdminProductsPage';
import { AdminSettingsPage } from '@/pages/AdminSettingsPage';

export function AdminRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AdminLoginPage />} />
      <Route element={<AdminProtectedRoute />}>
        <Route element={<AdminShellLayout />}>
          <Route index element={<AdminOverviewPage />} />
          <Route path="/orders" element={<AdminOrdersPage />} />
          <Route path="/products" element={<AdminProductsPage />} />
          <Route path="/offers" element={<AdminOffersPage />} />
          <Route path="/inventory" element={<AdminInventoryPage />} />
          <Route path="/coupons" element={<AdminCouponsPage />} />
          <Route path="/customers" element={<AdminCustomersPage />} />
          <Route path="/analytics" element={<AdminAnalyticsPage />} />
          <Route path="/activity-logs" element={<AdminActivityLogsPage />} />
          <Route path="/settings" element={<AdminSettingsPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
