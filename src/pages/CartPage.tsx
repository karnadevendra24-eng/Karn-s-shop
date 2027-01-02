import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Package,
  ShoppingCart,
  Tag,
  Trash2,
} from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { useCart } from '../context/CartContext';
import { apiFetch, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { formatBundleTypeLabel, formatInr } from '../shared/pricing';

interface CouponPreview {
  valid: boolean;
  couponCode?: string;
  description?: string;
  subtotalInr: number;
  discountInr: number;
  finalAmountInr: number;
}

export function CartPage() {
  const { cart, loading, refreshCart, removeFromCart, resolveOverlap, clearCart } = useCart();
  const { navigate } = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponPreview | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  // Reset applied coupon whenever cart contents change so discount is never stale
  const cartKey = cart.items.map((i) => i.productId).sort().join(',');
  useEffect(() => {
    setAppliedCoupon(null);
    setCouponError('');
  }, [cartKey]);

  const handleRemove = async (productId: string) => {
    setBusyId(productId);
    setError('');
    try {
      await removeFromCart(productId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove item.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveOverlap = async (removeProductIds: string[]) => {
    setBusyId('overlap');
    setError('');
    try {
      await resolveOverlap(removeProductIds);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not resolve overlap.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClear = async () => {
    setBusyId('clear');
    setError('');
    try {
      await clearCart();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not clear cart.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim() || cart.items.length === 0) return;
    setCouponError('');
    setCouponBusy(true);
    try {
      const res = await apiFetch<CouponPreview>('/api/store/coupons/preview', {
        method: 'POST',
        body: JSON.stringify({
          productIds: cart.items.map((i) => i.productId),
          couponCode: couponInput.trim(),
        }),
      });
      setAppliedCoupon(res);
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof ApiError ? err.message : 'Coupon is not valid for this cart.');
    } finally {
      setCouponBusy(false);
    }
  };

  const handleProceedToCheckout = () => {
    if (!cart.canCheckout) return;
    const qs = appliedCoupon?.couponCode
      ? `?mode=cart&coupon=${encodeURIComponent(appliedCoupon.couponCode)}`
      : '?mode=cart';
    navigate(`/checkout${qs}`);
  };

  const subtotalInr = appliedCoupon ? appliedCoupon.subtotalInr : cart.subtotalInr;
  const discountInr = appliedCoupon ? appliedCoupon.discountInr : 0;
  const finalAmountInr = appliedCoupon ? appliedCoupon.finalAmountInr : subtotalInr;

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#27272A] pb-6">
          <div>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs text-[#A19E95] hover:text-[#E2C87B]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Continue Browsing</span>
            </Link>
            <h1 className="mt-2 font-display text-3xl font-semibold text-[#F5F3EE]">
              Shopping Cart
            </h1>
            <p className="mt-1 text-sm text-[#A19E95]">
              Purchase individual eBooks and combo packs together in one checkout and one UPI verification.
            </p>
          </div>
          {cart.items.length > 0 && (
            <button
              type="button"
              disabled={busyId === 'clear'}
              onClick={handleClear}
              className="min-h-[38px] border border-[#27272A] px-4 text-xs font-medium text-[#A19E95] hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-50"
            >
              Clear Cart
            </button>
          )}
        </div>

        {error && (
          <div role="alert" className="mt-6 border border-rose-500/40 bg-rose-950/20 p-4 text-xs text-rose-300">
            {error}
          </div>
        )}

        {loading && cart.items.length === 0 ? (
          <div className="mt-8 h-64 animate-pulse bg-[#121214]" />
        ) : cart.items.length === 0 ? (
          <div className="mt-8 border border-[#27272A] bg-[#121214] p-12 text-center">
            <ShoppingCart className="mx-auto h-10 w-10 stroke-[1.4] text-[#6B6861]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-2xl text-[#F5F3EE]">Your cart is empty</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#A19E95]">
              Add individual eBooks or discounted Duo, Trio, and Combo packs to check out together in one payment.
            </p>
            <Link
              to="/"
              className="mt-6 inline-flex min-h-[44px] items-center gap-2 bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
            >
              <span>Browse eBooks &amp; Combos</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="mt-8 grid gap-8 lg:grid-cols-12">
            {/* Left: Cart Items + Overlap Resolution */}
            <div className="space-y-4 lg:col-span-8">
              {cart.overlaps.length > 0 && (
                <div
                  role="alert"
                  className="space-y-3 border border-amber-500/50 bg-amber-950/20 p-5"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
                    <div className="flex-1">
                      <h2 className="text-sm font-semibold text-amber-300">
                        Overlapping eBooks Detected — Resolve Before Checkout
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#D8D4C9]">
                        To make sure you are never charged twice for the same eBook, please resolve these overlapping items:
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3 border-t border-amber-500/25 pt-3">
                    {cart.overlaps.map((ov, idx) => (
                      <div
                        key={`${ov.sourceProductId}-${ov.conflictingProductId}-${idx}`}
                        className="flex flex-col gap-3 bg-[#0A0A0B]/70 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <p className="text-xs leading-relaxed text-[#F5F3EE]">{ov.message}</p>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyId === 'overlap'}
                            onClick={() => void handleResolveOverlap([ov.conflictingProductId])}
                            className="min-h-[34px] bg-[#C9A44C] px-3 text-[11px] font-semibold text-[#0A0A0B] hover:bg-[#D8B863] disabled:opacity-50"
                          >
                            {ov.type === 'BUNDLE_VS_INDIVIDUAL'
                              ? 'Keep Bundle (Remove Book)'
                              : `Keep "${ov.sourceTitle.slice(0, 18)}${ov.sourceTitle.length > 18 ? '…' : ''}"`}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === 'overlap'}
                            onClick={() => void handleResolveOverlap([ov.sourceProductId])}
                            className="min-h-[34px] border border-[#27272A] px-3 text-[11px] font-medium text-[#D8D4C9] hover:border-rose-400 hover:text-rose-300 disabled:opacity-50"
                          >
                            {ov.type === 'BUNDLE_VS_INDIVIDUAL'
                              ? 'Remove Bundle'
                              : `Remove "${ov.sourceTitle.slice(0, 18)}${ov.sourceTitle.length > 18 ? '…' : ''}"`}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {cart.items.map((item) => {
                const { product } = item;
                const isBundle = product.productType === 'BUNDLE';
                const hasDiscount =
                  isBundle &&
                  typeof product.combinedIndividualPriceInr === 'number' &&
                  typeof product.savingsInr === 'number' &&
                  product.savingsInr > 0;

                return (
                  <div
                    key={item.productId}
                    className={`flex gap-4 border bg-[#121214] p-4 sm:gap-5 sm:p-5 ${
                      item.alreadyOwned ? 'border-rose-500/40' : 'border-[#27272A]'
                    }`}
                  >
                    <Link to={`/product/${product.id}`} className="w-20 shrink-0 sm:w-24">
                      <BookCover
                        title={product.title}
                        imageUrl={product.coverImageUrl}
                        classNameLabel={item.className.toUpperCase()}
                        compact
                      />
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold tracking-[0.12em] uppercase">
                            <span className={isBundle ? 'inline-flex items-center gap-1 text-[#E2C87B]' : 'text-[#A19E95]'}>
                              {isBundle && <Package className="h-3 w-3" aria-hidden="true" />}
                              <span>
                                {isBundle ? formatBundleTypeLabel(product.bundleType) : 'Individual eBook'}
                              </span>
                            </span>
                            <span className="text-[#6B6861]">·</span>
                            <span className="text-[#A19E95]">{item.className}</span>
                          </div>

                          <Link
                            to={`/product/${product.id}`}
                            className="mt-1 block font-display text-lg leading-snug font-semibold text-[#F5F3EE] hover:text-[#E2C87B]"
                          >
                            {product.title}
                          </Link>

                          {isBundle && product.includedProducts && product.includedProducts.length > 0 && (
                            <p className="mt-1.5 text-xs text-[#A19E95]">
                              Includes ({product.includedProducts.length}):{' '}
                              <span className="text-[#D8D4C9]">
                                {product.includedProducts.map((b) => b.title).join(' · ')}
                              </span>
                            </p>
                          )}

                          {item.alreadyOwned && (
                            <p className="mt-1.5 text-xs font-medium text-rose-300">
                              Already unlocked in My Library — remove to continue checkout.
                            </p>
                          )}
                          {item.partiallyOwned && (
                            <p className="mt-1.5 text-xs text-amber-300">
                              Note: You already own {item.ownedIncludedTitles.join(', ')} in My Library.
                            </p>
                          )}
                        </div>

                        <div className="shrink-0 text-left tabular-nums sm:text-right">
                          <p className="text-base font-semibold text-[#E2C87B]">
                            {formatInr(product.effectivePriceInr)}
                          </p>
                          {hasDiscount && (
                            <>
                              <p className="text-xs text-[#6B6861] line-through">
                                {formatInr(product.combinedIndividualPriceInr!)}
                              </p>
                              <p className="text-[11px] font-medium text-emerald-400">
                                Save {formatInr(product.savingsInr!)}
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-[#27272A] pt-3 text-xs">
                        <span className="text-[#A19E95]">
                          Qty: <strong className="text-[#F5F3EE]">1</strong>{' '}
                          <span className="text-[#6B6861]">(Digital PDF license)</span>
                        </span>
                        <button
                          type="button"
                          disabled={busyId === item.productId}
                          onClick={() => void handleRemove(item.productId)}
                          aria-label={`Remove ${product.title}`}
                          className="inline-flex items-center gap-1.5 text-[#A19E95] transition-colors hover:text-rose-300 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Order Summary + Coupon */}
            <aside className="space-y-5 lg:col-span-4">
              <div className="border border-[#27272A] bg-[#121214] p-5">
                <h2 className="flex items-center gap-2 text-sm font-medium text-[#F5F3EE]">
                  <Tag className="h-4 w-4 text-[#C9A44C]" aria-hidden="true" />
                  <span>Apply Coupon Code</span>
                </h2>
                <form onSubmit={handleApplyCoupon} className="mt-3 flex gap-2">
                  <label htmlFor="cart-coupon" className="sr-only">
                    Coupon code
                  </label>
                  <input
                    id="cart-coupon"
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Enter code"
                    className="min-h-[40px] flex-1 border border-[#27272A] bg-[#0A0A0B] px-3 font-mono text-xs uppercase text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={couponBusy || !couponInput.trim()}
                    className="min-h-[40px] border border-[#C9A44C] px-3.5 text-xs font-semibold text-[#E2C87B] hover:bg-[#C9A44C] hover:text-[#0A0A0B] disabled:opacity-50"
                  >
                    {couponBusy ? 'Checking…' : 'Apply'}
                  </button>
                </form>
                {couponError && (
                  <p role="alert" className="mt-2 text-xs text-rose-400">
                    {couponError}
                  </p>
                )}
                {appliedCoupon && (
                  <div className="mt-3 flex items-center justify-between border-t border-[#27272A] pt-2.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        <strong>{appliedCoupon.couponCode}</strong> (−{formatInr(appliedCoupon.discountInr)})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponInput('');
                      }}
                      className="text-[#A19E95] hover:text-[#F5F3EE]"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <div className="border border-[#27272A] bg-[#121214] p-6">
                <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Cart Summary</h2>
                <dl className="mt-4 space-y-2.5 border-b border-[#27272A] pb-4 text-sm">
                  <div className="flex items-center justify-between text-xs text-[#A19E95]">
                    <dt>Cart Items</dt>
                    <dd className="tabular-nums text-[#F5F3EE]">
                      {cart.items.length} item{cart.items.length === 1 ? '' : 's'} ({cart.totalUniqueBookCount} eBook{cart.totalUniqueBookCount === 1 ? '' : 's'})
                    </dd>
                  </div>
                  {cart.bundleSavingsInr > 0 && (
                    <div className="flex items-center justify-between text-xs">
                      <dt className="text-[#A19E95]">Bundle Savings</dt>
                      <dd className="tabular-nums text-emerald-400">
                        −{formatInr(cart.bundleSavingsInr)}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-[#A19E95]">Subtotal</dt>
                    <dd className="tabular-nums text-[#F5F3EE]">{formatInr(subtotalInr)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#A19E95]">
                      Coupon Discount{appliedCoupon?.couponCode ? ` (${appliedCoupon.couponCode})` : ''}
                    </dt>
                    <dd className="tabular-nums text-emerald-400">
                      {discountInr > 0 ? `−${formatInr(discountInr)}` : '₹0'}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex items-baseline justify-between">
                  <span className="text-sm font-medium text-[#F5F3EE]">Final Payable</span>
                  <span className="font-display text-3xl font-semibold tabular-nums text-[#E2C87B]">
                    {formatInr(finalAmountInr)}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={!cart.canCheckout}
                  onClick={handleProceedToCheckout}
                  className="mt-6 flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>
                    {cart.overlaps.length > 0
                      ? 'Resolve Overlaps to Checkout'
                      : cart.hasOwnedItems
                        ? 'Remove Owned Items to Checkout'
                        : 'Proceed to Checkout'}
                  </span>
                  {cart.canCheckout && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </button>
                <p className="mt-3 text-center text-[11px] text-[#A19E95]">
                  All items are purchased together in one order and one manual UPI verification.
                </p>
              </div>
            </aside>
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
