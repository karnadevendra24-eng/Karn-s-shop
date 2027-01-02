import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, Clock, Copy, ExternalLink, Upload } from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { OrderStatusText } from '../components/StatusLabel';
import { apiFetch, ApiError } from '../lib/api';
import { Link } from '../lib/router';
import { formatBundleTypeLabel, formatDateTimeIn, formatInr, isValidUtr } from '../shared/pricing';
import type { OrderRecord, PaymentSubmissionRecord, PublicProduct } from '../shared/types';

interface OrderDetailPayload {
  order: OrderRecord;
  submissions: PaymentSubmissionRecord[];
  product: PublicProduct | null;
  hasEntitlement: boolean;
  paymentConfig: {
    paymentConfigured: boolean;
    upiId: string;
    payeeName: string;
    upiQrImageUrl: string | null;
    generatedQrDataUrl: string | null;
    upiUri: string | null;
    upiDeepLinkEnabled: boolean;
    supportEmail: string;
    supportPhone: string;
    supportHours: string;
  };
}

export function OrderDetailPage({ orderId }: { orderId: string }) {
  const [data, setData] = useState<OrderDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const [utr, setUtr] = useState('');
  const [payerNote, setPayerNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const loadOrder = useCallback(async () => {
    try {
      const res = await apiFetch<OrderDetailPayload>(`/api/orders/${encodeURIComponent(orderId)}`);
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Order not found.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const handleCopyUpi = async () => {
    if (!data?.paymentConfig.upiId) return;
    try {
      await navigator.clipboard.writeText(data.paymentConfig.upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    const cleaned = utr.trim().replace(/\s+/g, '');
    if (!isValidUtr(cleaned)) {
      setSubmitError('Please enter a valid UTR / transaction reference (6–32 letters or digits).');
      return;
    }

    setSubmitBusy(true);
    try {
      const formData = new FormData();
      formData.append('utr', cleaned);
      formData.append('payerNote', payerNote.trim());
      if (proofFile) {
        formData.append('proofImage', proofFile);
      }
      await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/submit-utr`, {
        method: 'POST',
        body: formData,
      });
      setUtr('');
      setPayerNote('');
      setProofFile(null);
      await loadOrder();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Could not submit payment details.');
    } finally {
      setSubmitBusy(false);
    }
  };

  const order = data?.order;
  const paymentConfigured = Boolean(data?.paymentConfig.paymentConfigured);
  const qrSrc = paymentConfigured ? data?.paymentConfig.upiQrImageUrl || null : null;
  const needsPaymentAction = order?.status === 'AWAITING_PAYMENT' || order?.status === 'REJECTED';
  const canSubmitPayment = needsPaymentAction && paymentConfigured;

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <Link
          to="/orders"
          className="inline-flex items-center gap-2 text-xs text-[#A19E95] hover:text-[#F5F3EE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to My Orders</span>
        </Link>

        {loading ? (
          <div className="mt-8 h-72 animate-pulse bg-[#121214]" />
        ) : error || !order || !data ? (
          <div className="mt-8 border border-rose-500/40 bg-rose-950/20 p-6 text-sm text-rose-300">
            {error || 'Order not found.'}
          </div>
        ) : (
          <div className="mt-6 space-y-8">
            {/* Order Header */}
            <div className="flex flex-col gap-4 border-b border-[#27272A] pb-6 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="font-mono text-xs text-[#E2C87B]">{order.orderRef}</p>
                <h1 className="mt-1 font-display text-3xl font-semibold text-[#F5F3EE]">
                  {order.productTitle}
                </h1>
                <p className="mt-1.5 text-xs text-[#A19E95]">
                  Created {formatDateTimeIn(order.createdAt)} · Manual UPI Checkout
                </p>
              </div>
              <div className="flex flex-col items-start gap-1.5 sm:items-end">
                <OrderStatusText status={order.status} />
                <p className="font-display text-2xl font-semibold tabular-nums text-[#F5F3EE]">
                  {formatInr(order.finalAmountInr)}
                </p>
              </div>
            </div>

            {/* PENDING APPROVAL — Exact Required Copy */}
            {order.status === 'PENDING_VERIFICATION' && (
              <section
                aria-labelledby="pending-approval-title"
                className="border border-amber-500/40 bg-[#121214] p-6 sm:p-8"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-amber-400">
                    <Clock className="h-4 w-4" aria-hidden="true" />
                    <span>PENDING APPROVAL</span>
                  </div>
                  <span className="font-mono text-xs text-[#A19E95]">Ref: {order.orderRef}</span>
                </div>
                <h2
                  id="pending-approval-title"
                  className="mt-4 font-display text-2xl font-semibold text-[#F5F3EE]"
                >
                  Payment Under Verification
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#D8D4C9]">
                  Your payment details have been submitted successfully. Your order is awaiting admin verification. Please do not make another payment unless our support team asks you to. Once your payment is verified, your eBook will become available in My Library.
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#27272A] pt-4 text-xs text-[#A19E95]">
                  <span>
                    Submitted UTR: <strong className="font-mono text-[#F5F3EE]">{order.latestUtr || '—'}</strong>
                  </span>
                  <span>
                    Support:{' '}
                    <Link to="/contact" className="text-[#E2C87B] hover:underline">
                      {data.paymentConfig.supportEmail}
                    </Link>
                  </span>
                </div>
              </section>
            )}

            {/* APPROVED & PAID */}
            {order.status === 'PAID' && (
              <section className="border border-emerald-500/40 bg-[#121214] p-6 sm:p-8">
                <p className="text-xs font-semibold tracking-[0.12em] text-emerald-400">
                  VERIFIED &amp; APPROVED
                </p>
                <h2 className="mt-2 font-display text-2xl font-semibold text-[#F5F3EE]">
                  Your eBook is ready in My Library
                </h2>
                <p className="mt-2 text-sm text-[#D8D4C9]">
                  Payment for order {order.orderRef} was verified on {formatDateTimeIn(order.paidAt)}. Download your copy securely from My Library anytime.
                </p>
                <div className="mt-5">
                  <Link
                    to="/library"
                    className="inline-flex min-h-[42px] items-center bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
                  >
                    Open My Library
                  </Link>
                </div>
              </section>
            )}

            {/* REJECTED NOTICE */}
            {order.status === 'REJECTED' && (
              <section className="border border-rose-500/40 bg-rose-950/20 p-6">
                <h2 className="font-display text-xl font-semibold text-rose-300">
                  Payment verification rejected — action needed
                </h2>
                <p className="mt-2 text-sm text-[#D8D4C9]">
                  {order.adminNote ||
                    'Our team could not match the submitted UTR against bank/UPI settlement records.'}
                </p>
                <p className="mt-2 text-xs text-[#A19E95]">
                  Please double-check your UPI app receipt and resubmit the correct UTR below, or reach out to{' '}
                  <Link to="/contact" className="text-[#E2C87B] hover:underline">
                    {data.paymentConfig.supportEmail}
                  </Link>{' '}
                  before making another transfer.
                </p>
              </section>
            )}

            {/* Payment Setup Pending — Do NOT accept payment submissions */}
            {needsPaymentAction && !paymentConfigured && (
              <section
                aria-labelledby="payment-setup-pending-title"
                className="border border-amber-500/40 bg-[#121214] p-6 sm:p-8"
              >
                <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-amber-400 uppercase">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Payment setup pending</span>
                </div>
                <h2
                  id="payment-setup-pending-title"
                  className="mt-3 font-display text-2xl font-semibold text-[#F5F3EE]"
                >
                  Payments Are Temporarily Paused
                </h2>
                <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#D8D4C9]">
                  Our official UPI QR code and payment details have not been finalized yet. Please do not send money or submit payment details right now. Once payment setup is complete, this order page will display the verified QR code and UPI ID automatically.
                </p>
                <p className="mt-4 text-xs text-[#A19E95]">
                  Need help? Contact{' '}
                  <Link to="/contact" className="text-[#E2C87B] hover:underline">
                    {data.paymentConfig.supportEmail}
                  </Link>
                  .
                </p>
              </section>
            )}

            {/* Manual UPI Payment Instructions & UTR Submission */}
            {canSubmitPayment && (
              <div className="grid gap-8 lg:grid-cols-12">
                <div className="border border-[#27272A] bg-[#121214] p-6 lg:col-span-5">
                  <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                    Step 1: Pay via UPI
                  </h2>
                  <p className="mt-1.5 text-xs text-[#A19E95]">
                    Send exactly <strong className="text-[#F5F3EE] tabular-nums">{formatInr(order.finalAmountInr)}</strong> to the official payee below. Never enter your UPI PIN on this website.
                  </p>

                  {qrSrc && (
                    <div className="mt-5 flex justify-center border border-[#27272A] bg-[#0A0A0B] p-2">
                      <img
                        src={qrSrc}
                        alt={`UPI QR Code for ${order.orderRef}`}
                        className="max-h-80 w-auto max-w-full object-contain"
                      />
                    </div>
                  )}

                  <dl className="mt-5 space-y-3 text-xs">
                    <div>
                      <dt className="text-[#A19E95]">Payee Name</dt>
                      <dd className="mt-0.5 font-medium text-[#F5F3EE]">
                        {data.paymentConfig.payeeName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#A19E95]">UPI ID</dt>
                      <dd className="mt-1 flex items-center justify-between gap-2 border border-[#27272A] bg-[#0A0A0B] px-3 py-2">
                        <span className="truncate font-mono text-xs text-[#F5F3EE]">
                          {data.paymentConfig.upiId}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyUpi}
                          className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#E2C87B] hover:underline"
                        >
                          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copied ? 'Copied' : 'Copy'}</span>
                        </button>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#A19E95]">Order Reference Note</dt>
                      <dd className="mt-0.5 font-mono text-[#E2C87B]">{order.orderRef}</dd>
                    </div>
                  </dl>

                  {data.paymentConfig.upiDeepLinkEnabled && data.paymentConfig.upiUri && (
                    <a
                      href={data.paymentConfig.upiUri}
                      className="mt-5 flex min-h-[42px] w-full items-center justify-center gap-2 border border-[#C9A44C] px-4 text-xs font-semibold text-[#E2C87B] transition-colors hover:bg-[#C9A44C] hover:text-[#0A0A0B]"
                    >
                      <span>Open UPI App</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <div className="border border-[#27272A] bg-[#121214] p-6 lg:col-span-7">
                  <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                    Step 2: Submit UTR Reference
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#A19E95]">
                    Submitting a UTR or screenshot does <strong className="text-[#F5F3EE]">not</strong> automatically confirm payment. Our admin team verifies the actual bank/UPI record before unlocking your eBook.
                  </p>

                  <form onSubmit={handleSubmitUtr} className="mt-6 space-y-4">
                    {submitError && (
                      <div role="alert" className="border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-300">
                        {submitError}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label htmlFor="utr-input" className="block text-xs font-medium text-[#D8D4C9]">
                        UTR / Transaction Reference Number *
                      </label>
                      <input
                        id="utr-input"
                        type="text"
                        required
                        value={utr}
                        onChange={(e) => setUtr(e.target.value)}
                        placeholder="e.g., 412345678901"
                        className="min-h-[44px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 font-mono text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="payer-note" className="block text-xs font-medium text-[#D8D4C9]">
                        Optional note <span className="text-[#6B6861]">(e.g., UPI app used)</span>
                      </label>
                      <input
                        id="payer-note"
                        type="text"
                        value={payerNote}
                        onChange={(e) => setPayerNote(e.target.value)}
                        placeholder="Paid via PhonePe / GPay / Paytm"
                        className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="proof-upload" className="block text-xs font-medium text-[#D8D4C9]">
                        Payment screenshot <span className="text-[#6B6861]">(optional, PNG/JPG/WebP, max 5MB)</span>
                      </label>
                      <label
                        htmlFor="proof-upload"
                        className="flex min-h-[44px] cursor-pointer items-center gap-2 border border-dashed border-[#27272A] bg-[#0A0A0B] px-3.5 text-xs text-[#A19E95] hover:border-[#C9A44C]"
                      >
                        <Upload className="h-4 w-4 text-[#C9A44C]" aria-hidden="true" />
                        <span className="truncate">
                          {proofFile ? proofFile.name : 'Choose screenshot file…'}
                        </span>
                      </label>
                      <input
                        id="proof-upload"
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                        className="sr-only"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitBusy}
                      className="flex min-h-[46px] w-full items-center justify-center bg-[#C9A44C] px-6 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:opacity-60"
                    >
                      {submitBusy ? 'Submitting…' : 'Submit Payment Details for Verification'}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* Items Breakdown (supports multi-product & bundle orders) */}
            {Array.isArray(order.items) && order.items.length > 0 && (
              <div className="border border-[#27272A] bg-[#121214] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold text-[#F5F3EE]">
                    Order Items ({order.items.length})
                  </h2>
                  <span className="text-xs text-[#E2C87B]">
                    Unlocks {order.entitledProductIds?.length || order.items.length} eBook
                    {(order.entitledProductIds?.length || order.items.length) === 1 ? '' : 's'} in My Library
                  </span>
                </div>
                <ul className="mt-4 divide-y divide-[#27272A]">
                  {order.items.map((item) => (
                    <li key={item.productId} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-xs font-medium text-[#E2C87B]">
                          {item.productType === 'BUNDLE'
                            ? formatBundleTypeLabel(item.bundleType)
                            : 'Individual eBook'}
                        </p>
                        <p className="text-sm font-medium text-[#F5F3EE]">{item.title}</p>
                        {item.productType === 'BUNDLE' &&
                          Array.isArray(item.includedTitles) &&
                          item.includedTitles.length > 0 && (
                            <p className="mt-1 text-xs text-[#A19E95]">
                              Includes: {item.includedTitles.join(' · ')}
                            </p>
                          )}
                      </div>
                      <div className="shrink-0 text-left sm:text-right tabular-nums">
                        <p className="text-sm font-semibold text-[#F5F3EE]">
                          {formatInr(item.unitPriceInr)}
                        </p>
                        {item.originalCombinedPriceInr &&
                          item.originalCombinedPriceInr > item.unitPriceInr && (
                            <p className="text-xs text-[#6B6861] line-through">
                              {formatInr(item.originalCombinedPriceInr)}
                            </p>
                          )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Amount Breakdown */}
            <div className="border border-[#27272A] bg-[#121214] p-6">
              <h2 className="font-display text-lg font-semibold text-[#F5F3EE]">Payment Summary</h2>
              <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-[#A19E95]">Subtotal</dt>
                  <dd className="mt-1 tabular-nums text-[#F5F3EE]">{formatInr(order.subtotalInr)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#A19E95]">Coupon</dt>
                  <dd className="mt-1 font-mono text-xs text-[#F5F3EE]">{order.couponCode || 'None'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#A19E95]">Discount</dt>
                  <dd className="mt-1 tabular-nums text-emerald-400">
                    {order.discountInr > 0 ? `−${formatInr(order.discountInr)}` : '₹0'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#A19E95]">Final Amount</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-[#E2C87B]">
                    {formatInr(order.finalAmountInr)}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Submission History */}
            {data.submissions.length > 0 && (
              <div className="border border-[#27272A] bg-[#121214] p-6">
                <h2 className="font-display text-lg font-semibold text-[#F5F3EE]">
                  Submission History
                </h2>
                <div className="mt-4 divide-y divide-[#27272A]">
                  {data.submissions.map((sub) => (
                    <div key={sub.id} className="flex flex-col gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-0.5">
                        <p className="font-mono text-[#F5F3EE]">UTR: {sub.utr}</p>
                        <p className="text-[#A19E95]">{formatDateTimeIn(sub.createdAt)}</p>
                        {sub.decisionNote && (
                          <p className="text-[#D8D4C9]">Note: {sub.decisionNote}</p>
                        )}
                      </div>
                      <OrderStatusText status={sub.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
