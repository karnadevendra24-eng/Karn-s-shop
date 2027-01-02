import React, { useState } from 'react';
import {
  BookOpen,
  ClipboardList,
  CreditCard,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  QrCode,
  ScrollText,
  Settings,
  ShieldCheck,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Link, useRouter } from '../lib/router';
import { hasAdminPermission } from '../shared/pricing';
import type { AdminPermission } from '../shared/types';

interface NavEntry {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: AdminPermission;
}

const ADMIN_NAV: NavEntry[] = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard, permission: 'VIEW_OVERVIEW' },
  { label: 'eBooks', to: '/admin/products', icon: BookOpen, permission: 'MANAGE_PRODUCTS' },
  { label: 'Combos & Bundles', to: '/admin/bundles', icon: Package, permission: 'MANAGE_PRODUCTS' },
  { label: 'Classes & Subjects', to: '/admin/classes', icon: FolderTree, permission: 'MANAGE_CLASSES' },
  { label: 'Payments', to: '/admin/payments', icon: CreditCard, permission: 'VERIFY_PAYMENTS' },
  { label: 'Orders', to: '/admin/orders', icon: ClipboardList, permission: 'VIEW_ORDERS' },
  { label: 'UPI Settings', to: '/admin/upi-settings', icon: QrCode, permission: 'MANAGE_UPI_SETTINGS' },
  { label: 'Coupons', to: '/admin/coupons', icon: Tag, permission: 'MANAGE_COUPONS' },
  { label: 'Customers', to: '/admin/customers', icon: Users, permission: 'MANAGE_CUSTOMERS' },
  { label: 'Admins', to: '/admin/admins', icon: ShieldCheck, permission: 'MANAGE_ADMINS' },
  { label: 'Settings', to: '/admin/settings', icon: Settings, permission: 'VIEW_OVERVIEW' },
  { label: 'Audit Logs', to: '/admin/audit-logs', icon: ScrollText, permission: 'VIEW_AUDIT_LOGS' },
];

export function AdminLayout({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { pathname, navigate } = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const allowedNav = ADMIN_NAV.filter((item) =>
    hasAdminPermission(user?.adminProfile, item.permission)
  );

  const isActive = (to: string) => {
    if (to === '/admin') return pathname === '/admin';
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/admin/login', { replace: true });
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#121214] px-4 py-6">
      <div>
        <div className="px-2 pb-6">
          <p className="font-display text-lg font-semibold tracking-[0.06em] text-[#F5F3EE]">
            KARN BROTHERS
          </p>
          <p className="mt-0.5 text-[11px] font-medium tracking-[0.12em] text-[#E2C87B]">
            ADMIN CONSOLE
          </p>
        </div>
        <nav aria-label="Admin navigation" className="space-y-1">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setDrawerOpen(false)}
                className={`flex min-h-[40px] items-center gap-3 px-3 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#C9A44C]/15 text-[#E2C87B]'
                    : 'text-[#A19E95] hover:bg-[#18181B] hover:text-[#F5F3EE]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-[#27272A] pt-4">
        <div className="px-2">
          <p className="truncate text-xs font-medium text-[#F5F3EE]">{user?.email}</p>
          <p className="mt-0.5 font-mono text-[11px] text-[#C9A44C]">
            {user?.adminProfile?.role || 'ADMIN'}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <a
            href="/"
            className="flex min-h-[36px] items-center px-2 text-xs text-[#A19E95] hover:text-[#F5F3EE]"
          >
            View Customer Store
          </a>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex min-h-[36px] items-center gap-2 px-2 text-left text-xs text-[#A19E95] hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#0A0A0B] text-[#F5F3EE]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#27272A] lg:block lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 border-r border-[#27272A] bg-[#121214]">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close admin menu"
            onClick={() => setDrawerOpen(false)}
            className="flex-1 bg-black/70"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-[64px] items-center justify-between gap-4 border-b border-[#27272A] bg-[#0A0A0B]/95 px-4 backdrop-blur-sm sm:px-8 lg:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            aria-label="Toggle admin menu"
            className="flex h-10 w-10 items-center justify-center border border-[#27272A] text-[#F5F3EE]"
          >
            {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <span className="font-display text-base font-semibold tracking-[0.06em] text-[#F5F3EE]">
            KARN BROTHERS
          </span>
          <span className="w-10" />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8">
          <div className="flex flex-col gap-4 border-b border-[#27272A] pb-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-3xl font-semibold text-[#F5F3EE]">{title}</h1>
              {subtitle && <p className="mt-1.5 text-sm text-[#A19E95]">{subtitle}</p>}
            </div>
            {action && <div className="shrink-0">{action}</div>}
          </div>
          <div className="mt-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
