import React, { useCallback, useEffect, useState } from 'react';
import { AdminLayout } from '../../components/AdminLayout';
import { ConfirmModal } from '../../components/ConfirmModal';
import { apiFetch, ApiError } from '../../lib/api';
import { formatDateTimeIn } from '../../shared/pricing';
import { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, type AdminPermission, type AdminRole, type PublicAdminProfile, type PublicUser } from '../../shared/types';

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
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AdminRole>('ORDER_ADMIN');
  const [permissions, setPermissions] = useState<AdminPermission[]>(DEFAULT_ROLE_PERMISSIONS.ORDER_ADMIN);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState<AdminRow | null>(null);
  const [editingPermsUserId, setEditingPermsUserId] = useState<string | null>(null);
  const [editingPermsDraft, setEditingPermsDraft] = useState<AdminPermission[]>([]);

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

  const handleRoleSelect = (nextRole: AdminRole) => {
    setRole(nextRole);
    setPermissions([...DEFAULT_ROLE_PERMISSIONS[nextRole]]);
  };

  const togglePerm = (perm: AdminPermission) => {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/admins', {
        method: 'POST',
        body: JSON.stringify({ email, displayName, password, role, permissions }),
      });
      setEmail('');
      setDisplayName('');
      setPassword('');
      setNotice('Admin account created with assigned least-privilege permissions.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create admin.');
    }
  };

  const confirmDeactivate = async () => {
    if (!deactivateTarget) return;
    try {
      await apiFetch(`/api/admin/admins/${deactivateTarget.userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !deactivateTarget.active }),
      });
      setNotice(`Admin ${deactivateTarget.email} status updated and sessions revoked if deactivated.`);
      setDeactivateTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed.');
    }
  };

  const revokeSessions = async (admin: AdminRow) => {
    const res = await apiFetch<{ revokedCount: number }>(
      `/api/admin/admins/${admin.userId}/revoke-sessions`,
      { method: 'POST' }
    );
    setNotice(`Revoked ${res.revokedCount} active session(s) for ${admin.email}.`);
    await load();
  };

  const openPermEditor = (admin: AdminRow) => {
    if (editingPermsUserId === admin.userId) {
      setEditingPermsUserId(null);
      setEditingPermsDraft([]);
      return;
    }
    setEditingPermsUserId(admin.userId);
    setEditingPermsDraft([...admin.permissions]);
  };

  const toggleEditPerm = (perm: AdminPermission) => {
    setEditingPermsDraft((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const savePermissions = async (admin: AdminRow) => {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/admins/${admin.userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ permissions: editingPermsDraft }),
      });
      setNotice(`Updated permissions for ${admin.email}.`);
      setEditingPermsUserId(null);
      setEditingPermsDraft([]);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update permissions.');
    }
  };

  return (
    <AdminLayout
      title="Admin Management"
      subtitle="Master Admin only. Assign granular roles and permissions; deactivating an admin immediately revokes active sessions."
    >
      {error && <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid gap-8 lg:grid-cols-12">
        <form onSubmit={handleInvite} className="space-y-4 border border-[#27272A] bg-[#121214] p-6 lg:col-span-5">
          <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Invite / Create Admin</h2>
          <input
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Full name"
            className="min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@karnbrothers.in"
            className="min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
          />
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Initial password (min 8 chars)"
            className="min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
          />
          <div>
            <label className="block text-xs text-[#A19E95]">Role Preset</label>
            <select
              value={role}
              onChange={(e) => handleRoleSelect(e.target.value as AdminRole)}
              className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
            >
              <option value="ORDER_ADMIN">ORDER_ADMIN</option>
              <option value="PRODUCT_ADMIN">PRODUCT_ADMIN</option>
              <option value="SUPPORT_ADMIN">SUPPORT_ADMIN</option>
              <option value="CUSTOM_ADMIN">CUSTOM_ADMIN</option>
              <option value="MASTER_ADMIN">MASTER_ADMIN</option>
            </select>
          </div>
          {role !== 'MASTER_ADMIN' && (
            <div className="space-y-2 border-t border-[#27272A] pt-3">
              <p className="text-xs font-medium text-[#D8D4C9]">Granular Permissions</p>
              <div className="grid grid-cols-1 gap-1.5 text-xs">
                {ALL_PERMISSIONS.map((perm) => (
                  <label key={perm} className="flex items-center gap-2 text-[#A19E95]">
                    <input
                      type="checkbox"
                      checked={permissions.includes(perm)}
                      onChange={() => togglePerm(perm)}
                      className="accent-[#C9A44C]"
                    />
                    <span className="font-mono text-[11px]">{perm}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <button
            type="submit"
            className="min-h-[42px] w-full bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B]"
          >
            Create Admin Account
          </button>
        </form>

        <section className="space-y-3 lg:col-span-7">
          {admins.map((a) => (
            <div key={a.userId} className="border border-[#27272A] bg-[#121214] p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-[#F5F3EE]">{a.displayName}</p>
                  <p className="text-xs text-[#A19E95]">{a.email}</p>
                  <p className="mt-1.5 font-mono text-xs text-[#E2C87B]">
                    {a.role} · {a.active ? 'Active' : 'Deactivated'} · {a.activeSessionsCount} session(s)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {a.role !== 'MASTER_ADMIN' && (
                    <button
                      type="button"
                      onClick={() => openPermEditor(a)}
                      className="text-[#E2C87B] hover:underline"
                    >
                      {editingPermsUserId === a.userId ? 'Close' : 'Permissions'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => revokeSessions(a)}
                    className="text-[#D8D4C9] hover:text-[#E2C87B]"
                  >
                    Revoke Sessions
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeactivateTarget(a)}
                    className={a.active ? 'text-rose-400 hover:underline' : 'text-emerald-400 hover:underline'}
                  >
                    {a.active ? 'Deactivate' : 'Reactivate'}
                  </button>
                </div>
              </div>

              {a.role !== 'MASTER_ADMIN' && editingPermsUserId === a.userId && (
                <div className="mt-4 space-y-3 border-t border-[#27272A] pt-4">
                  <p className="text-xs font-medium text-[#D8D4C9]">
                    Explicit permissions for {a.email}
                  </p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {ALL_PERMISSIONS.map((perm) => (
                      <label key={perm} className="flex items-center gap-2 text-[#A19E95]">
                        <input
                          type="checkbox"
                          checked={editingPermsDraft.includes(perm)}
                          onChange={() => toggleEditPerm(perm)}
                          className="accent-[#C9A44C]"
                        />
                        <span className="font-mono text-[11px]">{perm}</span>
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => savePermissions(a)}
                    className="min-h-[36px] bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B]"
                  >
                    Save Permissions
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      </div>

      <ConfirmModal
        open={Boolean(deactivateTarget)}
        title={deactivateTarget?.active ? 'Deactivate admin account?' : 'Reactivate admin account?'}
        message={
          deactivateTarget?.active
            ? `${deactivateTarget.email} will immediately lose admin access and all active sessions will be revoked.`
            : `${deactivateTarget?.email} will regain admin access with their assigned permissions.`
        }
        confirmLabel={deactivateTarget?.active ? 'Deactivate & Revoke' : 'Reactivate'}
        destructive={Boolean(deactivateTarget?.active)}
        onConfirm={confirmDeactivate}
        onCancel={() => setDeactivateTarget(null)}
      />
    </AdminLayout>
  );
}
