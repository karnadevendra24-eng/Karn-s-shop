import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AdminLayout } from '../../components/AdminLayout';
import { OrderStatusText } from '../../components/StatusLabel';
import { apiFetch, ApiError, apiUrl } from '../../lib/api';
import { formatDateTimeIn, formatInr } from '../../shared/pricing';
import type { OrderItemSnapshot, OrderRecord, PaymentSubmissionRecord } from '../../shared/types';

interface AdminPaymentRow extends PaymentSubmissionRecord {
  orderItems?: OrderItemSnapshot[];
  entitledTitles?: string[];
}

export function AdminPaymentsPage() {
  const [submissions, setSubmissions] = useState<AdminPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reasonById, setReasonById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<{ submissions: AdminPaymentRow[] }>('/api/admin/payments');
      setSubmissions(res.submissions);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load payment queue.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(onFocus, 15000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  const decide = async (sub: PaymentSubmissionRecord, decision: 'APPROVE' | 'REJECT') => {
    setError('');
    setNotice('');
    setBusyId(sub.id);
    try {
      await apiFetch(`/api/admin/payments/${sub.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: reasonById[sub.id] || '',
        }),
      });
      setNotice(
        decision === 'APPROVE'
          ? `Approved ${sub.orderRef} — entitlement granted in My Library.`
          : `Rejected ${sub.orderRef} — download access remains blocked.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Decision failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminLayout
      title="Payment Verification"
      subtitle="Verify the actual bank or UPI settlement outside this website before approving. Never approve solely because a UTR or screenshot was entered."
      action={
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          className="inline-flex min-h-[38px] items-center gap-2 border border-[#27272A] bg-[#121214] px-4 text-xs font-medium text-[#F5F3EE] hover:border-[#C9A44C] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      }
    >
      {error && <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}

      {loading ? (
        <div className="h-48 animate-pulse bg-[#121214]" />
      ) : submissions.length === 0 ? (
        <div className="border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A19E95]">
          No payment submissions found yet.
        </div>
      ) : (
        <div className="space-y-4">
          {submissions.map((sub) => (
            <div key={sub.id} className="border border-[#27272A] bg-[#121214] p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-xs font-semibold text-[#E2C87B]">{sub.orderRef}</span>
                    <OrderStatusText status={sub.status} />
                  </div>
                  <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                    {sub.productTitle} — <span className="tabular-nums">{formatInr(sub.amountInr)}</span>
                  </h2>
                  {Array.isArray(sub.entitledTitles) && sub.entitledTitles.length > 1 && (
                    <p className="text-xs text-[#E2C87B]">
                      Unlocks {sub.entitledTitles.length} eBooks: {sub.entitledTitles.join(' · ')}
                    </p>
                  )}
                  <p className="text-xs text-[#A19E95]">
                    Customer: <span className="text-[#F5F3EE]">{sub.userEmail}</span> · Submitted{' '}
                    {formatDateTimeIn(sub.createdAt)}
                  </p>
                  <p className="font-mono text-sm text-[#F5F3EE]">UTR: {sub.utr}</p>
                  {sub.payerNote && (
                    <p className="text-xs text-[#D8D4C9]">Payer note: {sub.payerNote}</p>
                  )}
                  {sub.decisionNote && (
                    <p className="text-xs text-[#A19E95]">
                      Review note: {sub.decisionNote} ({sub.reviewedByEmail})
                    </p>
                  )}
                </div>

                {sub.proofImageUrl && (
                  <div className="shrink-0">
                    <a
                      href={apiUrl(sub.proofImageUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="block border border-[#27272A] bg-[#0A0A0B] p-1"
                    >
                      <img
                        src={apiUrl(sub.proofImageUrl)}
                        alt={`Payment proof for ${sub.orderRef}`}
                        className="h-28 w-40 object-cover"
                      />
                    </a>
                    <p className="mt-1 text-center text-[11px] text-[#A19E95]">Submitted Proof</p>
                  </div>
                )}
              </div>

              {sub.status === 'PENDING_VERIFICATION' && (
                <div className="mt-5 flex flex-col gap-3 border-t border-[#27272A] pt-4 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={reasonById[sub.id] || ''}
                    onChange={(e) => setReasonById((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                    placeholder="Verification reference or rejection reason (optional)"
                    className="min-h-[40px] flex-1 border border-[#27272A] bg-[#0A0A0B] px-3 text-xs text-[#F5F3EE]"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === sub.id}
                      onClick={() => decide(sub, 'REJECT')}
                      className="min-h-[40px] border border-rose-500/60 px-4 text-xs font-semibold text-rose-300 hover:bg-rose-950/40 disabled:opacity-50"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={busyId === sub.id}
                      onClick={() => decide(sub, 'APPROVE')}
                      className="min-h-[40px] bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      Verify &amp; Approve
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}

export function AdminOrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('ALL');

  const load = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<{ orders: OrderRecord[] }>('/api/admin/orders');
      setOrders(res.orders);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load orders.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(onFocus, 15000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  const updateSupport = async (orderId: string, supportStatus: string) => {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/orders/${orderId}/support`, {
        method: 'PATCH',
        body: JSON.stringify({ supportStatus }),
      });
      setNotice(`Order support status updated to ${supportStatus}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update support status.');
    }
  };

  const visible = orders.filter((o) => filter === 'ALL' || o.status === filter);

  return (
    <AdminLayout
      title="Orders"
      subtitle="All customer orders with server-calculated pricing, UTR references, and support tracking."
      action={
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          className="inline-flex min-h-[38px] items-center gap-2 border border-[#27272A] bg-[#121214] px-4 text-xs font-medium text-[#F5F3EE] hover:border-[#C9A44C] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      }
    >
      {error && <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}
      <div className="mb-5 flex flex-wrap gap-1 border border-[#27272A] bg-[#121214] p-1 w-fit">
        {['ALL', 'AWAITING_PAYMENT', 'PENDING_VERIFICATION', 'PAID', 'REJECTED'].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setFilter(s)}
            className={`min-h-[34px] px-3 text-xs font-medium whitespace-nowrap ${
              filter === s ? 'bg-[#C9A44C] text-[#0A0A0B]' : 'text-[#A19E95] hover:text-[#F5F3EE]'
            }`}
          >
            {s === 'ALL' ? 'All Orders' : s.replace('_', ' ')}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-48 animate-pulse bg-[#121214]" />
      ) : visible.length === 0 ? (
        <div className="border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A19E95]">
          No orders matching this filter.
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#27272A]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#27272A] bg-[#121214] text-xs text-[#A19E95]">
              <tr>
                <th className="px-4 py-3.5">Order ID</th>
                <th className="px-4 py-3.5">Customer</th>
                <th className="px-4 py-3.5">eBook</th>
                <th className="px-4 py-3.5">Amount</th>
                <th className="px-4 py-3.5">UTR</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Support</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {visible.map((o) => (
                <tr key={o.id} className="hover:bg-[#121214]/50">
                  <td className="px-4 py-3.5 font-mono text-xs text-[#E2C87B] whitespace-nowrap">{o.orderRef}</td>
                  <td className="px-4 py-3.5 text-xs text-[#D8D4C9]">{o.userEmail}</td>
                  <td className="px-4 py-3.5 text-xs text-[#F5F3EE]">
                    <p>{o.productTitle}</p>
                    {(o.items && o.items.length > 1) ||
                    (o.entitledProductIds && o.entitledProductIds.length > 1) ? (
                      <p className="mt-0.5 text-[11px] text-[#E2C87B]">
                        {o.items?.length || 1} item{(o.items?.length || 1) === 1 ? '' : 's'} · Unlocks{' '}
                        {o.entitledProductIds?.length || o.items?.length || 1} eBooks
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5 text-xs tabular-nums text-[#F5F3EE] whitespace-nowrap">
                    {formatInr(o.finalAmountInr)}
                    {o.couponCode && <span className="ml-1 text-[#A19E95]">({o.couponCode})</span>}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-[#A19E95] whitespace-nowrap">{o.latestUtr || '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <OrderStatusText status={o.status} />
                  </td>
                  <td className="px-4 py-3.5">
                    <select
                      aria-label={`Support status for ${o.orderRef}`}
                      value={o.supportStatus}
                      onChange={(e) => updateSupport(o.id, e.target.value)}
                      className="min-h-[32px] border border-[#27272A] bg-[#0A0A0B] px-2 text-xs text-[#F5F3EE]"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_REVIEW">IN_REVIEW</option>
                      <option value="RESOLVED">RESOLVED</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminLayout>
  );
}
