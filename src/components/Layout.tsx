import React, { useState } from 'react';
import { Menu, Search, ShoppingCart, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { Link, useRouter } from '../lib/router';

export function CustomerLayout({
  children,
  announcement,
  searchQuery,
  onSearchChange,
}: {
  children: React.ReactNode;
  announcement?: string;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
}) {
  const { publicInfo, user } = useAuth();
  const { itemCount } = useCart();
  const { pathname, navigate } = useRouter();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState('');

  const bannerText = announcement ?? publicInfo?.announcementBanner ?? '';
  const showBanner = Boolean(bannerText && !bannerDismissed);

  const navItems = [
    { label: 'Store', to: '/' },
    { label: 'Classes', to: '/class/class-9' },
    { label: itemCount > 0 ? `Cart (${itemCount})` : 'Cart', to: '/cart' },
    { label: 'Orders', to: '/orders' },
    { label: 'Library', to: '/library' },
    { label: 'Contact', to: '/contact' },
  ];

  const isActive = (to: string) => {
    if (to === '/') return pathname === '/';
    if (to.startsWith('/class/')) return pathname.startsWith('/class/');
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  const effectiveSearch = onSearchChange ? searchQuery ?? '' : localSearch;
  const handleSearchInput = (value: string) => {
    if (onSearchChange) {
      onSearchChange(value);
    } else {
      setLocalSearch(value);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSearchChange && localSearch.trim()) {
      navigate('/');
      setSearchOpen(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0A0A0B] text-[#F5F3EE]">
      {showBanner && (
        <div className="flex min-h-[34px] items-center justify-between gap-3 border-b border-[#C9A44C]/25 bg-[#121214] px-4 py-1 text-[11px] text-[#E2C87B] sm:px-6">
          <p className="truncate">{bannerText}</p>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss announcement"
            className="shrink-0 text-[#A19E95] transition-colors hover:text-[#F5F3EE]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Clean Dark Shopface Header — Centered Brand Wordmark, Menu Left, Search + Bag Right (NO Admin link) */}
      <header className="sticky top-0 z-40 border-b border-[#27272A] bg-[#0A0A0B]/95 backdrop-blur-sm">
        {/* Mobile Header: Menu | Centered Brand | Search + Bag */}
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-3 sm:px-6 md:hidden">
          <button
            type="button"
            onClick={() => {
              setMobileOpen((prev) => !prev);
              setSearchOpen(false);
            }}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="flex h-10 w-10 items-center justify-center text-[#F5F3EE] transition-colors hover:text-[#E2C87B]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <Link
            to="/"
            className="flex flex-col items-center leading-none whitespace-nowrap shrink-0"
          >
            <span className="font-display text-base font-semibold tracking-[0.12em] text-[#F5F3EE]">
              {publicInfo?.storeName || 'KARN BROTHERS'}
            </span>
            <span className="mt-0.5 h-px w-10 bg-[#C9A44C]" aria-hidden="true" />
          </Link>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((prev) => !prev);
                setMobileOpen(false);
              }}
              aria-label="Search eBooks"
              aria-expanded={searchOpen}
              className="flex h-10 w-9 items-center justify-center text-[#F5F3EE] transition-colors hover:text-[#E2C87B]"
            >
              {searchOpen ? <X className="h-4.5 w-4.5" /> : <Search className="h-5 w-5 stroke-[1.75]" />}
            </button>
            <Link
              to="/cart"
              ariaLabel={`Shopping cart, ${itemCount} item${itemCount === 1 ? '' : 's'}`}
              className="relative flex h-10 w-9 items-center justify-center text-[#F5F3EE] transition-colors hover:text-[#E2C87B]"
            >
              <ShoppingCart className="h-5 w-5 stroke-[1.75]" aria-hidden="true" />
              {itemCount > 0 && (
                <span className="absolute top-1.5 right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#C9A44C] px-1 text-[10px] font-bold leading-none tabular-nums text-[#0A0A0B]">
                  {itemCount}
                </span>
              )}
            </Link>
          </div>
        </div>

        {/* Desktop Header: Clean 3-zone dark shopface bar */}
        <div className="mx-auto hidden h-16 max-w-6xl items-center justify-between gap-6 px-6 md:flex">
          <Link
            to="/"
            className="font-display text-lg font-semibold tracking-[0.1em] text-[#F5F3EE] whitespace-nowrap shrink-0"
          >
            {publicInfo?.storeName || 'KARN BROTHERS'}
          </Link>

          <nav aria-label="Primary navigation" className="flex items-center gap-6">
            {navItems.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={`border-b py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive(item.to)
                    ? 'border-[#C9A44C] text-[#F5F3EE]'
                    : 'border-transparent text-[#A19E95] hover:text-[#F5F3EE]'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen((prev) => !prev)}
              aria-label="Search eBooks"
              className="flex h-10 w-10 items-center justify-center text-[#D8D4C9] transition-colors hover:text-[#E2C87B]"
            >
              {searchOpen ? <X className="h-4.5 w-4.5" /> : <Search className="h-4.5 w-4.5" />}
            </button>
            <Link
              to="/cart"
              ariaLabel={`Shopping cart, ${itemCount} item${itemCount === 1 ? '' : 's'}`}
              className="relative flex h-10 w-10 items-center justify-center text-[#D8D4C9] transition-colors hover:text-[#E2C87B]"
            >
              <ShoppingCart className="h-4.5 w-4.5" aria-hidden="true" />
              {itemCount > 0 && (
                <span className="absolute top-1 right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#C9A44C] px-1 text-[10px] font-bold leading-none tabular-nums text-[#0A0A0B]">
                  {itemCount}
                </span>
              )}
            </Link>
            <Link
              to={user ? '/profile' : '/login'}
              className="inline-flex min-h-[38px] items-center bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] whitespace-nowrap shrink-0"
            >
              {user ? 'Profile' : 'Sign In'}
            </Link>
          </div>
        </div>

        {/* Toggleable Search Bar */}
        {searchOpen && (
          <form
            onSubmit={handleSearchSubmit}
            className="border-t border-[#27272A] bg-[#121214] px-4 py-2.5 sm:px-6"
          >
            <div className="mx-auto flex max-w-6xl items-center gap-2">
              <Search className="h-4 w-4 shrink-0 text-[#A19E95]" aria-hidden="true" />
              <input
                type="search"
                value={effectiveSearch}
                onChange={(e) => handleSearchInput(e.target.value)}
                placeholder="Search eBooks, subjects, or classes…"
                autoFocus
                className="min-h-[38px] w-full bg-transparent text-sm text-[#F5F3EE] placeholder:text-[#6B6861] focus:outline-none"
              />
              {effectiveSearch && (
                <button
                  type="button"
                  onClick={() => handleSearchInput('')}
                  className="shrink-0 text-xs text-[#A19E95] hover:text-[#F5F3EE]"
                >
                  Clear
                </button>
              )}
            </div>
          </form>
        )}

        {/* Mobile Drawer Navigation */}
        {mobileOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-[#27272A] bg-[#121214] px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {navItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={`flex min-h-[44px] items-center px-2 text-sm font-medium ${
                    isActive(item.to) ? 'text-[#E2C87B]' : 'text-[#F5F3EE]'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
              <Link
                to={user ? '/profile' : '/login'}
                onClick={() => setMobileOpen(false)}
                className="mt-2 flex min-h-[44px] items-center justify-center bg-[#C9A44C] px-4 text-sm font-semibold text-[#0A0A0B]"
              >
                {user ? 'Profile' : 'Sign In'}
              </Link>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="mt-16 border-t border-[#27272A] bg-[#0A0A0B]">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 sm:flex-row sm:items-end sm:justify-between sm:px-6">
          <div className="space-y-1">
            <p className="font-display text-base font-semibold tracking-[0.06em] text-[#F5F3EE]">
              {publicInfo?.storeName || 'KARN BROTHERS'}
            </p>
            <p className="text-xs text-[#A19E95]">
              © {new Date().getFullYear()} {publicInfo?.publisherName || 'KARN BROTHERS PRIVATE LIMITED'}. All rights reserved.
            </p>
          </div>
          <nav aria-label="Footer links" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#A19E95]">
            <Link to="/terms" className="transition-colors hover:text-[#F5F3EE] whitespace-nowrap">
              Terms
            </Link>
            <Link to="/privacy" className="transition-colors hover:text-[#F5F3EE] whitespace-nowrap">
              Privacy
            </Link>
            <Link to="/refund-policy" className="transition-colors hover:text-[#F5F3EE] whitespace-nowrap">
              Refund Policy
            </Link>
            <Link to="/contact" className="transition-colors hover:text-[#F5F3EE] whitespace-nowrap">
              Contact
            </Link>
            {(user?.adminProfile?.active || publicInfo?.masterAdminSetupRequired) && (
              <a
                href={user?.adminProfile?.active ? '/admin' : '/admin/login'}
                className="transition-colors hover:text-[#E2C87B] whitespace-nowrap"
              >
                Admin
              </a>
            )}
          </nav>
        </div>
      </footer>
    </div>
  );
}
