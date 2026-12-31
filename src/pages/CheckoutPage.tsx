import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Tag } from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { useAuth } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { formatInr } from '../shared/pricing';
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

export function CheckoutPage({ productId }: { productId: string }) {
  const { publicInfo, refreshPublicInfo } = useAuth();
  const { navigate } = useRouter();
  const [product, setProduct] = useState<PublicProduct | null>(null);
  const [storeClass, setStoreClass] = useState<StoreClass | null>(null);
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
    apiFetch<{ product: PublicProduct; storeClass: StoreClass | null; owned: boolean }>(
      `/api/store/products/${encodeURIComponent(productId)}`
    )
      .then((res) => {
        if (!active) return;
        if (res.owned) {
          navigate('/library', { replace: true });
          return;
        }
        setProduct(res.product);
        setStoreClass(res.storeClass);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Could not load checkout.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [productId, navigate, refreshPublicInfo]);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || !couponInput.trim()) return;
    setCouponError('');
    setCouponBusy(true);
    try {
      const res = await apiFetch<CouponPreviewResponse>('/api/store/coupons/preview', {
        method: 'POST',
        body: JSON.stringify({ productId: product.id, couponCode: couponInput.trim() }),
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
    if (!product) return;
    setError('');
    setOrderBusy(true);
    try {
      const res = await apiFetch<{ order: OrderRecord }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          productId: product.id,
          couponCode: appliedCoupon?.couponCode || null,
        }),
      });
      navigate(`/orders/${res.order.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create order.');
    } finally {
      setOrderBusy(false);
    }
  };

  const subtotalInr = appliedCoupon ? appliedCoupon.subtotalInr : product?.effectivePriceInr || 0;
  const discountInr = appliedCoupon ? appliedCoupon.discountInr : 0;
  const finalAmountInr = appliedCoupon ? appliedCoupon.finalAmountInr : subtotalInr;

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <Link
          to={`/product/${productId}`}
          className="inline-flex items-center gap-2 text-xs text-[#A19E95] hover:text-[#F5F3EE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to eBook</span>
        </Link>

        <h1 className="mt-4 font-display text-3xl font-semibold text-[#F5F3EE]">Checkout</h1>
        <p className="mt-1.5 text-sm text-[#A19E95]">
          Final payable amount is calculated and locked by our server before UPI payment.
        </p>

        {loading ? (
          <div className="mt-8 h-64 animate-pulse bg-[#121214]" />
        ) : error && !product ? (
          <div className="mt-8 border border-rose-500/40 bg-rose-950/20 p-6 text-sm text-rose-300">
            {error}
          </div>
        ) : product ? (
          <div className="mt-8 grid gap-8 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="flex gap-5 border border-[#27272A] bg-[#121214] p-5">
                <div className="w-24 shrink-0">
                  <BookCover
                    title={product.title}
                    imageUrl={product.coverImageUrl}
                    classNameLabel={(storeClass?.name || '').toUpperCase()}
                    compact
                  />
                </div>
                <div className="flex flex-col justify-between">
                  <div>
                    <p className="text-xs text-[#A19E95]">
                      {storeClass?.name || 'Academic'} · {product.category}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-semibold text-[#F5F3EE]">
                      {product.title}
                    </h2>
                    {product.subtitle && (
                      <p className="mt-1 text-xs text-[#A19E95]">{product.subtitle}</p>
                    )}
                  </div>
                  <p className="text-base font-semibold tabular-nums text-[#F5F3EE]">
                    {formatInr(product.effectivePriceInr)}
                  </p>
                </div>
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
                      <CheckCircle2 className="h-3.5 w-3.5" />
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
                  <li>Create your order to lock the server-calculated amount and unique Order ID.</li>
                  <li>Scan the UPI QR code or copy our UPI ID to complete payment in your UPI app.</li>
                  <li>Submit your UTR / transaction reference (and optional screenshot) on the order screen.</li>
                  <li>Once an administrator verifies your payment against bank records, your eBook appears in My Library.</li>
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
                  disabled={orderBusy || !paymentConfigured}
                  className="mt-6 flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>
                    {!paymentConfigured
                      ? 'Payment Setup Pending'
                      : orderBusy
                        ? 'Creating Order…'
                        : 'Create Order & Pay via UPI'}
                  </span>
                  {paymentConfigured && !orderBusy && <ArrowRight className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </CustomerLayout>
  );
}
