import { useEffect, useState } from 'react';
import { CustomerLayout } from '../components/Layout';
import { OrderStatusText } from '../components/StatusLabel';
import { apiFetch } from '../lib/api';
import { Link } from '../lib/router';
import { formatDateTimeIn, formatInr } from '../shared/pricing';
import type { OrderRecord } from '../shared/types';

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch<{ orders: OrderRecord[] }>('/api/orders')
      .then((res) => {
        if (active) setOrders(res.orders);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="border-b border-[#27272A] pb-6">
          <h1 className="font-display text-3xl font-semibold text-[#F5F3EE]">My Orders</h1>
          <p className="mt-1.5 text-sm text-[#A19E95]">
            Track payment verification status and open any order to submit or review your UTR.
          </p>
        </div>

        {loading ? (
          <div className="mt-8 h-48 animate-pulse bg-[#121214]" />
        ) : orders.length === 0 ? (
          <div className="mt-8 border border-[#27272A] bg-[#121214] p-12 text-center">
            <p className="font-display text-xl text-[#F5F3EE]">No orders yet</p>
            <p className="mt-2 text-sm text-[#A19E95]">
              Choose an eBook from the store to start your first order.
            </p>
            <Link
              to="/"
              className="mt-6 inline-flex min-h-[42px] items-center bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
            >
              Browse Store
            </Link>
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto border border-[#27272A]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#27272A] bg-[#121214] text-xs font-medium text-[#A19E95]">
                <tr>
                  <th className="px-4 py-3.5">Order ID</th>
                  <th className="px-4 py-3.5">eBook</th>
                  <th className="px-4 py-3.5">Amount</th>
                  <th className="px-4 py-3.5">UTR</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Created</th>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {orders.map((order) => (
                  <tr key={order.id} className="hover:bg-[#121214]/60">
                    <td className="px-4 py-4 font-mono text-xs text-[#E2C87B] whitespace-nowrap">
                      {order.orderRef}
                    </td>
                    <td className="px-4 py-4 font-medium text-[#F5F3EE]">
                      <p>{order.productTitle}</p>
                      {(order.items && order.items.length > 1) ||
                      (order.entitledProductIds && order.entitledProductIds.length > 1) ? (
                        <p className="mt-0.5 text-[11px] font-normal text-[#A19E95]">
                          {order.items?.length || 1} item{(order.items?.length || 1) === 1 ? '' : 's'} ·{' '}
                          Unlocks {order.entitledProductIds?.length || order.items?.length || 1} eBooks
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-4 tabular-nums text-[#F5F3EE] whitespace-nowrap">
                      {formatInr(order.finalAmountInr)}
                    </td>
                    <td className="px-4 py-4 font-mono text-xs text-[#A19E95] whitespace-nowrap">
                      {order.latestUtr || '—'}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <OrderStatusText status={order.status} />
                    </td>
                    <td className="px-4 py-4 text-xs text-[#A19E95] whitespace-nowrap">
                      {formatDateTimeIn(order.createdAt)}
                    </td>
                    <td className="px-4 py-4 text-right whitespace-nowrap">
                      <Link
                        to={`/orders/${order.id}`}
                        className="text-xs font-medium text-[#E2C87B] hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
