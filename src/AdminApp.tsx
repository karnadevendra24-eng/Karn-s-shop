import React, { useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RouterProvider, useRouter } from './lib/router';
import { hasAdminPermission } from './shared/pricing';
import type { AdminPermission } from './shared/types';
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminNewProductPage, AdminProductsPage } from './pages/admin/AdminProductsPage';
import { AdminBundlesPage } from './pages/admin/AdminBundlesPage';
import { AdminClassesPage } from './pages/admin/AdminClassesPage';
import { AdminOrdersPage, AdminPaymentsPage } from './pages/admin/AdminPaymentsOrdersPage';
import { AdminCouponsPage } from './pages/admin/AdminCouponsPage';
import { AdminAdminsPage, AdminCustomersPage } from './pages/admin/AdminCustomersAdminsPage';
import { AdminAuditLogsPage, AdminSettingsPage } from './pages/admin/AdminSettingsAuditPage';
import { AdminUpiSettingsPage } from './pages/admin/AdminUpiSettingsPage';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0A0A0B] text-sm text-[#A19E95]">
      Loading KARN BROTHERS Admin Console…
    </div>
  );
}

function RequireAdmin({
  permission,
  children,
}: {
  permission?: AdminPermission;
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const { navigate } = useRouter();

  useEffect(() => {
    if (!loading && (!user || !user.adminProfile || !user.adminProfile.active)) {
      navigate('/admin/login', { replace: true });
    }
  }, [loading, user, navigate]);

  if (loading) return <LoadingScreen />;
  if (!user || !user.adminProfile || !user.adminProfile.active) return null;

  if (permission && !hasAdminPermission(user.adminProfile, permission)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0A0A0B] px-4 text-center">
        <h1 className="font-display text-3xl text-[#F5F3EE]">Access Denied</h1>
        <p className="mt-2 max-w-md text-sm text-[#A19E95]">
          Your admin role does not have permission ({permission}) to view this section.
        </p>
        <button
          type="button"
          onClick={() => navigate('/admin')}
          className="mt-6 min-h-[40px] bg-[#C9A44C] px-5 text-xs font-semibold text-[#0A0A0B]"
        >
          Back to Admin Overview
        </button>
      </div>
    );
  }

  return <>{children}</>;
}

function AdminRoutes() {
  const { pathname } = useRouter();
  const normalized =
    pathname === '/' || pathname === '/admin.html' ? '/admin' : pathname;

  if (normalized === '/admin/login' || normalized === '/login') {
    return <AdminLoginPage />;
  }
  if (normalized === '/admin/products/new') {
    return (
      <RequireAdmin permission="MANAGE_PRODUCTS">
        <AdminNewProductPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/products') {
    return (
      <RequireAdmin permission="MANAGE_PRODUCTS">
        <AdminProductsPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/bundles') {
    return (
      <RequireAdmin permission="MANAGE_PRODUCTS">
        <AdminBundlesPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/classes') {
    return (
      <RequireAdmin permission="MANAGE_CLASSES">
        <AdminClassesPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/payments') {
    return (
      <RequireAdmin permission="VERIFY_PAYMENTS">
        <AdminPaymentsPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/orders') {
    return (
      <RequireAdmin permission="VIEW_ORDERS">
        <AdminOrdersPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/coupons') {
    return (
      <RequireAdmin permission="MANAGE_COUPONS">
        <AdminCouponsPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/customers') {
    return (
      <RequireAdmin permission="MANAGE_CUSTOMERS">
        <AdminCustomersPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/admins') {
    return (
      <RequireAdmin permission="MANAGE_ADMINS">
        <AdminAdminsPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/upi-settings') {
    return (
      <RequireAdmin permission="MANAGE_UPI_SETTINGS">
        <AdminUpiSettingsPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/settings') {
    return (
      <RequireAdmin permission="VIEW_OVERVIEW">
        <AdminSettingsPage />
      </RequireAdmin>
    );
  }
  if (normalized === '/admin/audit-logs') {
    return (
      <RequireAdmin permission="VIEW_AUDIT_LOGS">
        <AdminAuditLogsPage />
      </RequireAdmin>
    );
  }

  return (
    <RequireAdmin permission="VIEW_OVERVIEW">
      <AdminOverviewPage />
    </RequireAdmin>
  );
}

export default function AdminApp() {
  return (
    <RouterProvider>
      <AuthProvider>
        <AdminRoutes />
      </AuthProvider>
    </RouterProvider>
  );
}
