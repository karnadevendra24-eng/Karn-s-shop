import React, { useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { matchRoute, RouterProvider, useRouter } from './lib/router';
import { hasAdminPermission } from './shared/pricing';
import type { AdminPermission } from './shared/types';
import { ForgotPasswordPage, LoginPage, SignupPage } from './pages/AuthPages';
import { StoreHomePage } from './pages/StoreHomePage';
import { ClassCatalogPage } from './pages/ClassCatalogPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { OrdersPage } from './pages/OrdersPage';
import { LibraryPage } from './pages/LibraryPage';
import { ProfilePage } from './pages/ProfilePage';
import { PolicyPage } from './pages/PolicyPages';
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
      Loading KARN BROTHERS…
    </div>
  );
}

function RequireCustomer({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const { navigate } = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      navigate('/login', { replace: true });
    }
  }, [loading, user, navigate]);

  if (loading) return <LoadingScreen />;
  if (!user) return null;
  return <>{children}</>;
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

function AppRoutes() {
  const { pathname } = useRouter();

  // Public auth & legal routes
  if (pathname === '/login') return <LoginPage />;
  if (pathname === '/signup') return <SignupPage />;
  if (pathname === '/forgot-password') return <ForgotPasswordPage />;
  if (pathname === '/terms') return <PolicyPage kind="TERMS" />;
  if (pathname === '/privacy') return <PolicyPage kind="PRIVACY" />;
  if (pathname === '/refund-policy') return <PolicyPage kind="REFUND" />;
  if (pathname === '/contact') return <PolicyPage kind="CONTACT" />;

  // Admin portal routes (never linked from customer nav; strictly RBAC-guarded)
  if (pathname === '/admin/login') return <AdminLoginPage />;
  if (pathname === '/admin') {
    return (
      <RequireAdmin permission="VIEW_OVERVIEW">
        <AdminOverviewPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/products/new') {
    return (
      <RequireAdmin permission="MANAGE_PRODUCTS">
        <AdminNewProductPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/products') {
    return (
      <RequireAdmin permission="MANAGE_PRODUCTS">
        <AdminProductsPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/bundles') {
    return (
      <RequireAdmin permission="MANAGE_PRODUCTS">
        <AdminBundlesPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/classes') {
    return (
      <RequireAdmin permission="MANAGE_CLASSES">
        <AdminClassesPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/payments') {
    return (
      <RequireAdmin permission="VERIFY_PAYMENTS">
        <AdminPaymentsPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/orders') {
    return (
      <RequireAdmin permission="VIEW_ORDERS">
        <AdminOrdersPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/coupons') {
    return (
      <RequireAdmin permission="MANAGE_COUPONS">
        <AdminCouponsPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/customers') {
    return (
      <RequireAdmin permission="MANAGE_CUSTOMERS">
        <AdminCustomersPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/admins') {
    return (
      <RequireAdmin permission="MANAGE_ADMINS">
        <AdminAdminsPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/upi-settings') {
    return (
      <RequireAdmin permission="MANAGE_UPI_SETTINGS">
        <AdminUpiSettingsPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/settings') {
    return (
      <RequireAdmin permission="VIEW_OVERVIEW">
        <AdminSettingsPage />
      </RequireAdmin>
    );
  }
  if (pathname === '/admin/audit-logs') {
    return (
      <RequireAdmin permission="VIEW_AUDIT_LOGS">
        <AdminAuditLogsPage />
      </RequireAdmin>
    );
  }

  // Protected customer store routes
  if (pathname === '/') {
    return (
      <RequireCustomer>
        <StoreHomePage />
      </RequireCustomer>
    );
  }
  const classMatch = matchRoute('/class/:classId', pathname);
  if (classMatch) {
    return (
      <RequireCustomer>
        <ClassCatalogPage classId={classMatch.classId} />
      </RequireCustomer>
    );
  }
  const productMatch = matchRoute('/product/:productId', pathname);
  if (productMatch) {
    return (
      <RequireCustomer>
        <ProductDetailPage productId={productMatch.productId} />
      </RequireCustomer>
    );
  }
  if (pathname === '/cart') {
    return (
      <RequireCustomer>
        <CartPage />
      </RequireCustomer>
    );
  }
  if (pathname === '/checkout') {
    return (
      <RequireCustomer>
        <CheckoutPage mode="cart" />
      </RequireCustomer>
    );
  }
  const checkoutMatch = matchRoute('/checkout/:productId', pathname);
  if (checkoutMatch) {
    return (
      <RequireCustomer>
        <CheckoutPage productId={checkoutMatch.productId} />
      </RequireCustomer>
    );
  }
  const orderDetailMatch = matchRoute('/orders/:orderId', pathname);
  if (orderDetailMatch) {
    return (
      <RequireCustomer>
        <OrderDetailPage orderId={orderDetailMatch.orderId} />
      </RequireCustomer>
    );
  }
  if (pathname === '/orders') {
    return (
      <RequireCustomer>
        <OrdersPage />
      </RequireCustomer>
    );
  }
  if (pathname === '/library') {
    return (
      <RequireCustomer>
        <LibraryPage />
      </RequireCustomer>
    );
  }
  if (pathname === '/profile') {
    return (
      <RequireCustomer>
        <ProfilePage />
      </RequireCustomer>
    );
  }

  // Fallback redirect to home (which gates on login)
  return (
    <RequireCustomer>
      <StoreHomePage />
    </RequireCustomer>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <AuthProvider>
        <CartProvider>
          <AppRoutes />
        </CartProvider>
      </AuthProvider>
    </RouterProvider>
  );
}
