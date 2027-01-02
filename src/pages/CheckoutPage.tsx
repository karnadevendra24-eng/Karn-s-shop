import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Package, Tag } from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { apiFetch, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { formatBundleTypeLabel, formatInr } from '../shared/pricing';
import type { OrderRecord, PublicProduct, StoreClass } from '../shared/types';

interface CouponPreviewResponse {
  valid: boolean;
  couponCode?: string;
  description?: string;
  subtotalInr: number;
  discountInr: number;
  finalAmountInr: number;
  error?: string;
}

interface CheckoutItemView {
  product: PublicProduct;
  className: string;
}

export function CheckoutPage({
  productId,
  mode = 'single',
}: {
  productId?: string;
  mode?: 'single' | 'cart';
}) {
  const { publicInfo, refreshPublicInfo } = useAuth();
  const { refreshCart } = useCart();
  const { navigate, search } = useRouter();
  const isCartMode = mode === 'cart' || !productId;

  const [items, setItems] = useState<CheckoutItemView[]>([]);
  const [bundleSavingsInr, setBundleSavingsInr] = useState(0);
  const [hasOverlap, setHasOverlap] = useState(false);
  const [overlapMessage, setOverlapMessage] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponPreviewResponse | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [orderBusy, setOrderBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const paymentConfigured = Boolean(publicInfo?.paymentConfigured);

  useEffect(() => {
    let active = true;
    void refreshPublicInfo();
    setLoading(true);
    setError('');

    const run = async () => {
      if (isCartMode) {
        const cartRes = await refreshCart();
        if (!active) return;
        if (cartRes.items.length === 0) {
          setItems([]);
          setLoading(false);
          return;
        }
        setItems(
          cartRes.items.map((i) => ({
            product: i.product,
            className: i.className,
          }))
        );
        setBundleSavingsInr(cartRes.bundleSavingsInr);
        setHasOverlap(cartRes.overlaps.length > 0);
        setOverlapMessage(cartRes.overlaps[0]?.message || '');
        if (cartRes.hasOwnedItems) {
          setError('One or more items in your cart are already unlocked in My Library. Please remove them in your Cart before checkout.');
        }

        const params = new URLSearchParams(search);
        const initialCoupon = params.get('coupon');
        if (initialCoupon) {
          setCouponInput(initialCoupon.toUpperCase());
          try {
            const preview = await apiFetch<CouponPreviewResponse>('/api/store/coupons/preview', {
              method: 'POST',
              body: JSON.stringify({
                productIds: cartRes.items.map((i) => i.productId),
                couponCode: initialCoupon,
              }),
            });
            if (active) setAppliedCoupon(preview);
          } catch (err) {
            if (active) setCouponError(err instanceof ApiError ? err.message : 'Coupon is not valid.');
          }
        }
        setLoading(false);
      } else if (productId) {
        try {
          const res = await apiFetch<{ product: PublicProduct; storeClass: StoreClass | null; owned: boolean }>(
            `/api/store/products/${encodeURIComponent(productId)}`
          );
          if (!active) return;
          if (res.owned) {
            navigate('/library', { replace: true });
            return;
          }
          setItems([
            {
              product: res.product,
              className: res.storeClass?.name || 'Academic',
            },
          ]);
          setBundleSavingsInr(
            res.product.productType === 'BUNDLE' ? res.product.savingsInr || 0 : 0
          );
        } catch (err) {
          if (active) setError(err instanceof ApiError ? err.message : 'Could not load checkout.');
        } finally {
          if (active) setLoading(false);
        }
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [isCartMode, productId, search, navigate, refreshPublicInfo, refreshCart]);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0 || !couponInput.trim()) return;
    setCouponError('');
    setCouponBusy(true);
    try {
      const res = await apiFetch<CouponPreviewResponse>('/api/store/coupons/preview', {
        method: 'POST',
        body: JSON.stringify({
          productIds: items.map((i) => i.product.id),
          couponCode: couponInput.trim(),
        }),
      });
      setAppliedCoupon(res);
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof ApiError ? err.message : 'Invalid coupon code.');
    } finally {
      setCouponBusy(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError('');
  };

  const handleCreateOrder = async () => {
    if (items.length === 0 || hasOverlap) return;
    setError('');
    setOrderBusy(true);
    try {
      const res = await apiFetch<{ order: OrderRecord }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify(
          isCartMode
            ? {
                fromCart: true,
                couponCode: appliedCoupon?.couponCode || null,
              }
            : {
                productId: items[0].product.id,
                couponCode: appliedCoupon?.couponCode || null,
              }
        ),
      });
      if (isCartMode) {
        await refreshCart();
      }
      navigate(`/orders/${res.order.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create order.');
    } finally {
      setOrderBusy(false);
    }
  };

  const rawSubtotal = items.reduce((sum, i) => sum + i.product.effectivePriceInr, 0);
  const subtotalInr = appliedCoupon ? appliedCoupon.subtotalInr : rawSubtotal;
  const discountInr = appliedCoupon ? appliedCoupon.discountInr : 0;
  const finalAmountInr = appliedCoupon ? appliedCoupon.finalAmountInr : subtotalInr;

  const totalUniqueBookCount = new Set(
    items.flatMap((i) =>
      i.product.productType === 'BUNDLE' && i.product.includedProductIds.length > 0
        ? i.product.includedProductIds
        : [i.product.id]
    )
  ).size;

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <Link
          to={isCartMode ? '/cart' : `/product/${productId}`}
          className="inline-flex items-center gap-2 text-xs text-[#A19E95] hover:text-[#F5F3EE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isCartMode ? 'Back to Cart' : 'Back to Product'}</span>
        </Link>

        <h1 className="mt-4 font-display text-3xl font-semibold text-[#F5F3EE]">
          {isCartMode ? 'Multi-Product Checkout' : 'Checkout'}
        </h1>
        <p className="mt-1.5 text-sm text-[#A19E95]">
          Final payable amount is calculated and locked by our server before one single UPI payment.
        </p>

        {loading ? (
          <div className="mt-8 h-64 animate-pulse bg-[#121214]" />
        ) : items.length === 0 ? (
          <div className="mt-8 border border-[#27272A] bg-[#121214] p-10 text-center">
            <p className="font-display text-xl text-[#F5F3EE]">Nothing ready for checkout</p>
            <p className="mt-2 text-sm text-[#A19E95]">
              {error || 'Your cart is currently empty. Add eBooks or bundles to proceed.'}
            </p>
            <Link
              to="/"
              className="mt-6 inline-flex min-h-[42px] items-center bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B]"
            >
              Browse Store
            </Link>
          </div>
        ) : (
          <div className="mt-8 grid gap-8 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              {hasOverlap && (
                <div role="alert" className="flex items-start gap-3 border border-amber-500/50 bg-amber-950/20 p-4 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-amber-300">Overlap detected</p>
                    <p className="mt-1">{overlapMessage}</p>
                    <Link to="/cart" className="mt-2 inline-block font-semibold text-[#E2C87B] underline">
                      Return to Cart to resolve overlap
                    </Link>
                  </div>
                </div>
              )}

              <div className="divide-y divide-[#27272A] border border-[#27272A] bg-[#121214]">
                {items.map(({ product, className }) => {
                  const isBundle = product.productType === 'BUNDLE';
                  return (
                    <div key={product.id} className="flex gap-4 p-4 sm:gap-5 sm:p-5">
                      <div className="w-20 shrink-0 sm:w-24">
                        <BookCover
                          title={product.title}
                          imageUrl={product.coverImageUrl}
                          classNameLabel={className.toUpperCase()}
                          compact
                        />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div>
                          <p className="inline-flex items-center gap-1.5 text-[11px] text-[#E2C87B]">
                            {isBundle && <Package className="h-3 w-3" aria-hidden="true" />}
                            <span>
                              {isBundle
                                ? `${formatBundleTypeLabel(product.bundleType)} · ${product.includedProducts?.length || product.includedProductIds.length} eBooks`
                                : `${className} · ${product.category}`}
                            </span>
                          </p>
                          <h2 className="mt-1 font-display text-lg font-semibold text-[#F5F3EE]">
                            {product.title}
                          </h2>
                          {isBundle && product.includedProducts && (
                            <p className="mt-1 text-xs text-[#A19E95]">
                              Includes: {product.includedProducts.map((b) => b.title).join(', ')}
                            </p>
                          )}
                        </div>
                        <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                          <span className="text-base font-semibold text-[#F5F3EE]">
                            {formatInr(product.effectivePriceInr)}
                          </span>
                          {isBundle &&
                            typeof product.combinedIndividualPriceInr === 'number' &&
                            (product.savingsInr || 0) > 0 && (
                              <span className="text-xs text-[#6B6861] line-through">
                                {formatInr(product.combinedIndividualPriceInr)}
                              </span>
                            )}
                          <span className="ml-auto text-xs text-[#A19E95]">Qty: 1</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border border-[#27272A] bg-[#121214] p-5">
                <h2 className="flex items-center gap-2 text-sm font-medium text-[#F5F3EE]">
                  <Tag className="h-4 w-4 text-[#C9A44C]" aria-hidden="true" />
                  <span>Apply Coupon Code</span>
                </h2>
                <form onSubmit={handleApplyCoupon} className="mt-3 flex gap-3">
                  <label htmlFor="coupon-code" className="sr-only">
                    Coupon code
                  </label>
                  <input
                    id="coupon-code"
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Enter coupon code"
                    className="min-h-[42px] flex-1 border border-[#27272A] bg-[#0A0A0B] px-3.5 font-mono text-xs uppercase text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={couponBusy || !couponInput.trim()}
                    className="min-h-[42px] border border-[#C9A44C] px-4 text-xs font-semibold text-[#E2C87B] transition-colors hover:bg-[#C9A44C] hover:text-[#0A0A0B] disabled:opacity-50 whitespace-nowrap"
                  >
                    {couponBusy ? 'Checking…' : 'Apply'}
                  </button>
                </form>

                {couponError && (
                  <p role="alert" className="mt-2.5 text-xs text-rose-400">
                    {couponError}
                  </p>
                )}

                {appliedCoupon && (
                  <div className="mt-3 flex items-center justify-between border-t border-[#27272A] pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        Applied <strong>{appliedCoupon.couponCode}</strong> (−{formatInr(appliedCoupon.discountInr)})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="text-[#A19E95] hover:text-[#F5F3EE]"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <div className="border border-[#27272A] bg-[#121214] p-5 text-xs leading-relaxed text-[#A19E95]">
                <p className="font-medium text-[#F5F3EE]">How Manual UPI Payment Works</p>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                  <li>Create ONE order containing all selected eBooks / bundles and lock the server-calculated amount.</li>
                  <li>Scan the UPI QR code or copy our UPI ID to complete ONE payment in your UPI app.</li>
                  <li>Submit your UTR / transaction reference (and optional screenshot) on the order screen.</li>
                  <li>Once an administrator verifies your payment, every included eBook unlocks separately inside My Library.</li>
                </ol>
                <p className="mt-2.5 text-[#E2C87B]">
                  We never ask for your UPI PIN, card number, or OTP.
                </p>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="border border-[#27272A] bg-[#121214] p-6">
                <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Order Summary</h2>
                <dl className="mt-5 space-y-3 border-b border-[#27272A] pb-5 text-sm">
                  <div className="flex items-center justify-between text-xs text-[#A19E95]">
                    <dt>Total eBooks Unlocked</dt>
                    <dd className="tabular-nums text-[#F5F3EE]">
                      {totalUniqueBookCount} eBook{totalUniqueBookCount === 1 ? '' : 's'}
                    </dd>
                  </div>
                  {bundleSavingsInr > 0 && (
                    <div className="flex items-center justify-between text-xs">
                      <dt className="text-[#A19E95]">Bundle Savings</dt>
                      <dd className="tabular-nums text-emerald-400">
                        −{formatInr(bundleSavingsInr)}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-[#A19E95]">Subtotal</dt>
                    <dd className="tabular-nums text-[#F5F3EE]">{formatInr(subtotalInr)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#A19E95]">
                      Discount{appliedCoupon?.couponCode ? ` (${appliedCoupon.couponCode})` : ''}
                    </dt>
                    <dd className="tabular-nums text-emerald-400">
                      {discountInr > 0 ? `−${formatInr(discountInr)}` : '₹0'}
                    </dd>
                  </div>
                </dl>
                <div className="mt-5 flex items-baseline justify-between">
                  <span className="text-sm font-medium text-[#F5F3EE]">Total Payable</span>
                  <span className="font-display text-3xl font-semibold tabular-nums text-[#E2C87B]">
                    {formatInr(finalAmountInr)}
                  </span>
                </div>

                {!paymentConfigured && (
                  <div
                    role="status"
                    className="mt-5 flex items-start gap-2.5 border border-amber-500/40 bg-[#0A0A0B] p-4 text-xs leading-relaxed text-[#D8D4C9]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                    <div>
                      <p className="font-semibold text-amber-400">Payment setup pending</p>
                      <p className="mt-1 text-[#A19E95]">
                        Official UPI QR code and payment details are not configured yet. Payment submissions are temporarily paused—please check back shortly or contact support.
                      </p>
                    </div>
                  </div>
                )}

                {error && (
                  <p role="alert" className="mt-4 text-xs text-rose-400">
                    {error}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleCreateOrder}
                  disabled={orderBusy || !paymentConfigured || hasOverlap}
                  className="mt-6 flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>
                    {!paymentConfigured
                      ? 'Payment Setup Pending'
                      : hasOverlap
                        ? 'Resolve Overlap in Cart'
                        : orderBusy
                          ? 'Creating Order…'
                          : 'Create Order & Pay via UPI'}
                  </span>
                  {paymentConfigured && !orderBusy && !hasOverlap && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
