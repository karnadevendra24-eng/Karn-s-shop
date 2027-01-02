import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AdminLayout } from '../../components/AdminLayout';
import { OrderStatusText } from '../../components/StatusLabel';
import { apiFetch, ApiError } from '../../lib/api';
import { Link } from '../../lib/router';
import { formatDateTimeIn, formatInr } from '../../shared/pricing';
import type { AuditLogRecord, OrderRecord, PaymentSubmissionRecord } from '../../shared/types';

interface OverviewPayload {
  metrics: {
    totalOrders: number;
    paidOrdersCount: number;
    pendingVerificationCount: number;
    publishedProductsCount: number;
    publishedBundlesCount?: number;
    bundleOrdersCount?: number;
    bundleRevenueInr?: number;
    totalCustomersCount: number;
    confirmedRevenueInr: number;
    pendingAmountNotRevenueInr: number;
  };
  couponUsage: Array<{
    id: string;
    code: string;
    usedCount: number;
    totalUsageLimit: number | null;
    active: boolean;
    totalDiscountInr: number;
  }>;
  recentAuditLogs: AuditLogRecord[];
  recentOrders: OrderRecord[];
  pendingSubmissions: PaymentSubmissionRecord[];
}

export function AdminOverviewPage() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch<OverviewPayload>('/api/admin/overview');
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load latest admin overview data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void load();
      }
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

  const m = data?.metrics;

  return (
    <AdminLayout
      title="Overview & Reports"
      subtitle="Pending payment submissions are shown separately and are never counted as confirmed revenue."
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
      {error && (
        <div role="alert" className="mb-6 border border-rose-500/40 bg-rose-950/20 p-4 text-xs text-rose-300">
          {error}
        </div>
      )}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 animate-pulse bg-[#121214]" />
          ))}
        </div>
      ) : (
        <div className="space-y-10">
          {/* KPI Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="border border-[#27272A] bg-[#121214] p-5">
              <p className="text-xs text-[#A19E95]">Confirmed Revenue</p>
              <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-emerald-400">
                {formatInr(m?.confirmedRevenueInr || 0)}
              </p>
              <p className="mt-1 text-xs text-[#A19E95]">
                {m?.paidOrdersCount || 0} approved order(s)
              </p>
            </div>
            <div className="border border-[#27272A] bg-[#121214] p-5">
              <p className="text-xs text-[#A19E95]">Pending Verification (Not Revenue)</p>
              <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-amber-400">
                {formatInr(m?.pendingAmountNotRevenueInr || 0)}
              </p>
              <p className="mt-1 text-xs text-[#A19E95]">
                {m?.pendingVerificationCount || 0} UTR submission(s) awaiting check
              </p>
            </div>
            <div className="border border-[#27272A] bg-[#121214] p-5">
              <p className="text-xs text-[#A19E95]">Published Catalog</p>
              <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#F5F3EE]">
                {m?.publishedProductsCount || 0}
              </p>
              <p className="mt-1 text-xs text-[#A19E95]">
                eBooks · {m?.publishedBundlesCount || 0} bundle{(m?.publishedBundlesCount || 0) === 1 ? '' : 's'}
              </p>
              {(m?.bundleOrdersCount || 0) > 0 && (
                <p className="mt-1 text-[11px] text-[#E2C87B]">
                  {m?.bundleOrdersCount} bundle order(s) · {formatInr(m?.bundleRevenueInr || 0)}
                </p>
              )}
            </div>
            <div className="border border-[#27272A] bg-[#121214] p-5">
              <p className="text-xs text-[#A19E95]">Customers</p>
              <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#F5F3EE]">
                {m?.totalCustomersCount || 0}
              </p>
              <p className="mt-1 text-xs text-[#A19E95]">{m?.totalOrders || 0} total order(s)</p>
            </div>
          </div>

          <div className="grid gap-8 lg:grid-cols-12">
            {/* Pending Payments Queue */}
            <section className="border border-[#27272A] bg-[#121214] p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                  Pending Payment Queue
                </h2>
                <Link to="/admin/payments" className="text-xs text-[#E2C87B] hover:underline">
                  Review All
                </Link>
              </div>
              {data?.pendingSubmissions.length === 0 ? (
                <p className="mt-4 text-sm text-[#A19E95]">No pending UTR submissions.</p>
              ) : (
                <div className="mt-4 divide-y divide-[#27272A]">
                  {data?.pendingSubmissions.map((sub) => (
                    <div key={sub.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                      <div>
                        <p className="font-medium text-[#F5F3EE]">
                          {sub.orderRef} · {sub.productTitle}
                        </p>
                        <p className="mt-0.5 font-mono text-[#A19E95]">
                          UTR: {sub.utr} · {sub.userEmail}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums text-[#E2C87B]">
                          {formatInr(sub.amountInr)}
                        </p>
                        <OrderStatusText status={sub.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Coupon Usage Report */}
            <section className="border border-[#27272A] bg-[#121214] p-6 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                  Coupon Usage
                </h2>
                <Link to="/admin/coupons" className="text-xs text-[#E2C87B] hover:underline">
                  Manage
                </Link>
              </div>
              {data?.couponUsage.length === 0 ? (
                <p className="mt-4 text-sm text-[#A19E95]">No coupons created yet.</p>
              ) : (
                <div className="mt-4 divide-y divide-[#27272A]">
                  {data?.couponUsage.map((c) => (
                    <div key={c.id} className="flex items-center justify-between py-2.5 text-xs">
                      <div>
                        <p className="font-mono font-medium text-[#E2C87B]">{c.code}</p>
                        <p className="text-[#A19E95]">
                          {c.active ? 'Active' : 'Inactive'} · Used {c.usedCount}
                          {c.totalUsageLimit ? ` / ${c.totalUsageLimit}` : ''}
                        </p>
                      </div>
                      <p className="tabular-nums text-[#F5F3EE]">
                        −{formatInr(c.totalDiscountInr)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Recent Audit Activity */}
          <section className="border border-[#27272A] bg-[#121214] p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                Recent Activity
              </h2>
              <Link to="/admin/audit-logs" className="text-xs text-[#E2C87B] hover:underline">
                Full Audit Log
              </Link>
            </div>
            <div className="mt-4 divide-y divide-[#27272A]">
              {data?.recentAuditLogs.map((log) => (
                <div key={log.id} className="flex flex-col gap-1 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <span className="font-mono text-[#E2C87B]">{log.action}</span>
                    <span className="mx-2 text-[#6B6861]">·</span>
                    <span className="text-[#D8D4C9]">{log.summary}</span>
                  </div>
                  <span className="shrink-0 text-[#A19E95]">{formatDateTimeIn(log.createdAt)}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </AdminLayout>
  );
}
