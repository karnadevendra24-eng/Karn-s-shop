import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { AdminLayout } from '../../components/AdminLayout';
import { apiFetch, ApiError } from '../../lib/api';
import { formatDateTimeIn } from '../../shared/pricing';
import type { PublicAdminProfile, PublicUser } from '../../shared/types';

interface CustomerRow extends PublicUser {
  ordersCount: number;
  entitlements: Array<{ id: string; productId: string; productTitle: string; active: boolean; orderRef: string }>;
}

export function AdminCustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; title: string }>>([]);
  const [grantTarget, setGrantTarget] = useState<{ userId: string; productId: string }>({ userId: '', productId: '' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ customers: CustomerRow[]; products: Array<{ id: string; title: string }> }>(
        '/api/admin/customers'
      );
      setCustomers(res.customers);
      setProducts(res.products);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load customers.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleStatus = async (c: CustomerRow) => {
    const next = c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await apiFetch(`/api/admin/customers/${c.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      setNotice(`${c.email} is now ${next}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Status update failed.');
    }
  };

  const handleManualGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantTarget.userId || !grantTarget.productId) return;
    try {
      await apiFetch('/api/admin/entitlements/manual', {
        method: 'POST',
        body: JSON.stringify({ ...grantTarget, reason: 'Manual support grant' }),
      });
      setNotice('Manual entitlement granted.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not grant access.');
    }
  };

  const handleRevoke = async (entId: string) => {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/entitlements/${entId}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Revoked by administrator' }),
      });
      setNotice('Access revoked.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke access.');
    }
  };

  return (
    <AdminLayout
      title="Customers & Access"
      subtitle="Review customer accounts, suspend abusive logins, and manage approved eBook entitlements."
    >
      {error && <div className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}

      {customers.length > 0 && products.length > 0 && (
        <form onSubmit={handleManualGrant} className="mb-6 flex flex-wrap items-end gap-3 border border-[#27272A] bg-[#121214] p-4">
          <div className="min-w-[200px] flex-1">
            <label className="block text-xs text-[#A19E95]">Customer</label>
            <select
              required
              value={grantTarget.userId}
              onChange={(e) => setGrantTarget((p) => ({ ...p, userId: e.target.value }))}
              className="mt-1 min-h-[38px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-xs text-[#F5F3EE]"
            >
              <option value="">Select customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.email}</option>
              ))}
            </select>
          </div>
          <div className="min-w-[200px] flex-1">
            <label className="block text-xs text-[#A19E95]">eBook</label>
            <select
              required
              value={grantTarget.productId}
              onChange={(e) => setGrantTarget((p) => ({ ...p, productId: e.target.value }))}
              className="mt-1 min-h-[38px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-xs text-[#F5F3EE]"
            >
              <option value="">Select eBook…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="min-h-[38px] bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B]"
          >
            Grant Manual Access
          </button>
        </form>
      )}

      {customers.length === 0 ? (
        <div className="border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A19E95]">
          No customer accounts registered yet.
        </div>
      ) : (
        <div className="space-y-3">
          {customers.map((c) => (
            <div key={c.id} className="border border-[#27272A] bg-[#121214] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-[#F5F3EE]">{c.email}</p>
                  <p className="mt-0.5 text-xs text-[#A19E95]">
                    {c.displayName} · {c.ordersCount} order(s) · Joined {formatDateTimeIn(c.createdAt)} ·{' '}
                    <span className={c.status === 'ACTIVE' ? 'text-emerald-400' : 'text-rose-400'}>
                      {c.status}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleStatus(c)}
                  className="text-xs font-medium text-[#E2C87B] hover:underline"
                >
                  {c.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                </button>
              </div>
              {c.entitlements.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-4 border-t border-[#27272A] pt-3 text-xs">
                  {c.entitlements.map((e) => (
                    <span key={e.id} className="text-[#D8D4C9]">
                      {e.productTitle} ({e.active ? 'Active' : 'Revoked'})
                      {e.active && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(e.id)}
                          className="ml-2 text-rose-400 hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}

interface AdminRow extends PublicAdminProfile {
  activeSessionsCount: number;
}

export function AdminAdminsPage() {
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ admins: AdminRow[] }>('/api/admin/admins');
      setAdmins(res.admins);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load admin list.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revokeSessions = async (admin: AdminRow) => {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ revokedCount: number }>(
        `/api/admin/admins/${admin.userId}/revoke-sessions`,
        { method: 'POST' }
      );
      setNotice(`Revoked ${res.revokedCount} active session(s) for ${admin.email}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke sessions.');
    }
  };

  return (
    <AdminLayout
      title="Admin Management"
      subtitle="Single Master Admin lock is enabled. Only the authorized owner account can access this Admin Console."
    >
      {error && <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-3 border border-[#C9A44C]/35 bg-[#121214] p-6 lg:col-span-5">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-[#E2C87B]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>SINGLE MASTER ADMIN LOCK</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Extra Admin Access Disabled</h2>
          <p className="text-xs leading-relaxed text-[#A19E95]">
            This store is locked to a single Master Admin owner account on the server. Creating secondary admins,
            claiming access with another email, or transferring ownership is blocked.
          </p>
        </div>

        <section className="space-y-3 lg:col-span-7">
          {admins.map((a) => (
            <div key={a.userId} className="border border-[#27272A] bg-[#121214] p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-[#F5F3EE]">{a.displayName}</p>
                  <p className="text-xs text-[#A19E95]">{a.email}</p>
                  <p className="mt-1.5 font-mono text-xs text-[#E2C87B]">
                    {a.role} · {a.active ? 'Active' : 'Deactivated'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revokeSessions(a)}
                  className="text-xs font-medium text-[#D8D4C9] hover:text-[#E2C87B]"
                >
                  Revoke All Sessions
                </button>
              </div>
            </div>
          ))}
        </section>
      </div>
    </AdminLayout>
  );
}
