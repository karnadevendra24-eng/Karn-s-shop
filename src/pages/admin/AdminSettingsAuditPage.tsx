import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { AdminLayout } from '../../components/AdminLayout';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, ApiError } from '../../lib/api';
import { Link } from '../../lib/router';
import { formatDateTimeIn } from '../../shared/pricing';
import type { AuditLogRecord, StoreSettings } from '../../shared/types';

export function AdminSettingsPage() {
  const { refreshPublicInfo } = useAuth();
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [paymentConfigured, setPaymentConfigured] = useState(false);
  const [canManageUpi, setCanManageUpi] = useState(false);
  const [canManageWebsite, setCanManageWebsite] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        settings: StoreSettings;
        paymentConfigured: boolean;
        canManageUpi: boolean;
        canManageWebsite: boolean;
        smtpConfigured: boolean;
      }>('/api/admin/settings');
      setSettings(res.settings);
      setPaymentConfigured(Boolean(res.paymentConfigured));
      setCanManageUpi(res.canManageUpi);
      setCanManageWebsite(res.canManageWebsite);
      setSmtpConfigured(res.smtpConfigured);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load settings.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/settings/website', {
        method: 'PUT',
        body: JSON.stringify({
          storeName: settings.storeName,
          publisherName: settings.publisherName,
          tagline: settings.tagline,
          supportEmail: settings.supportEmail,
          supportPhone: settings.supportPhone,
          supportHours: settings.supportHours,
          announcementBanner: settings.announcementBanner,
          requireEmailVerification: settings.requireEmailVerification,
          allowCouponStacking: settings.allowCouponStacking,
          termsContent: settings.termsContent,
          privacyContent: settings.privacyContent,
          refundContent: settings.refundContent,
        }),
      });
      await refreshPublicInfo();
      setNotice('Website settings updated.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save website settings.');
    }
  };

  return (
    <AdminLayout
      title="Settings & UPI Configuration"
      subtitle="UPI settings require explicit MANAGE_UPI_SETTINGS permission and every change is audited."
    >
      {error && <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}

      {!settings ? (
        <div className="h-56 animate-pulse bg-[#121214]" />
      ) : (
        <div className="space-y-8">
          <section className="flex flex-col gap-4 border border-[#27272A] bg-[#121214] p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p
                className={`text-[11px] font-semibold tracking-[0.12em] uppercase ${
                  paymentConfigured ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {paymentConfigured ? 'UPI Payments Active' : 'Payment setup pending'}
              </p>
              <h2 className="mt-1 font-display text-xl font-semibold text-[#F5F3EE]">
                Manual UPI QR &amp; Payee Details
              </h2>
              <p className="mt-1 text-xs text-[#A19E95]">
                {canManageUpi
                  ? 'Upload or replace the UPI QR code image, preview before saving, and update UPI ID or payee name live.'
                  : 'Your current role does not have permission (MANAGE_UPI_SETTINGS) to edit UPI payment details.'}
              </p>
            </div>
            {canManageUpi && (
              <Link
                to="/admin/upi-settings"
                className="inline-flex min-h-[42px] shrink-0 items-center gap-2 bg-[#C9A44C] px-5 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863] whitespace-nowrap"
              >
                <span>Open UPI Settings</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </section>

          <section className="border border-[#27272A] bg-[#121214] p-6">
            <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Website &amp; Policy Settings</h2>
            <p className="mt-1 text-xs text-[#A19E95]">
              Email delivery adapter: {smtpConfigured ? 'SMTP env vars detected' : 'Not configured (preview token mode)'}
            </p>
            {!canManageWebsite ? (
              <p className="mt-3 text-xs text-[#A19E95]">
                Your current role cannot modify website settings.
              </p>
            ) : (
              <form onSubmit={handleSaveWebsite} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs text-[#A19E95]">Store Name</label>
                    <input
                      required
                      value={settings.storeName}
                      onChange={(e) => setSettings({ ...settings, storeName: e.target.value })}
                      className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#A19E95]">Publisher Display Name</label>
                    <input
                      required
                      value={settings.publisherName}
                      onChange={(e) => setSettings({ ...settings, publisherName: e.target.value })}
                      className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#A19E95]">Support Email</label>
                    <input
                      type="email"
                      required
                      value={settings.supportEmail}
                      onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                      className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#A19E95]">Support Phone (optional)</label>
                    <input
                      value={settings.supportPhone}
                      onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })}
                      className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[#A19E95]">Announcement Banner</label>
                    <input
                      value={settings.announcementBanner}
                      onChange={(e) => setSettings({ ...settings, announcementBanner: e.target.value })}
                      className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#D8D4C9]">
                  <input
                    type="checkbox"
                    checked={settings.requireEmailVerification}
                    onChange={(e) =>
                      setSettings({ ...settings, requireEmailVerification: e.target.checked })
                    }
                    className="accent-[#C9A44C]"
                  />
                  <span>Require email verification before placing orders</span>
                </label>
                <div>
                  <label className="block text-xs text-[#A19E95]">Terms of Service (Placeholder)</label>
                  <textarea
                    rows={4}
                    value={settings.termsContent}
                    onChange={(e) => setSettings({ ...settings, termsContent: e.target.value })}
                    className="mt-1 w-full border border-[#27272A] bg-[#0A0A0B] p-3 text-xs text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A19E95]">Privacy Policy (Placeholder)</label>
                  <textarea
                    rows={4}
                    value={settings.privacyContent}
                    onChange={(e) => setSettings({ ...settings, privacyContent: e.target.value })}
                    className="mt-1 w-full border border-[#27272A] bg-[#0A0A0B] p-3 text-xs text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A19E95]">Refund Policy (Placeholder)</label>
                  <textarea
                    rows={4}
                    value={settings.refundContent}
                    onChange={(e) => setSettings({ ...settings, refundContent: e.target.value })}
                    className="mt-1 w-full border border-[#27272A] bg-[#0A0A0B] p-3 text-xs text-[#F5F3EE]"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[42px] bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B]"
                >
                  Save Website Settings
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </AdminLayout>
  );
}

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ logs: AuditLogRecord[] }>('/api/admin/audit-logs')
      .then((res) => setLogs(res.logs))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminLayout
      title="Audit Logs"
      subtitle="Chronological append-only trail of authentication, admin, product, coupon, UPI, and payment decisions."
    >
      {loading ? (
        <div className="h-48 animate-pulse bg-[#121214]" />
      ) : (
        <div className="overflow-x-auto border border-[#27272A]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#27272A] bg-[#121214] text-[#A19E95]">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-[#121214]/50">
                  <td className="px-4 py-3 tabular-nums text-[#A19E95] whitespace-nowrap">
                    {formatDateTimeIn(log.createdAt)}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#E2C87B] whitespace-nowrap">{log.action}</td>
                  <td className="px-4 py-3 text-[#D8D4C9] whitespace-nowrap">
                    {log.actorEmail} <span className="text-[#6B6861]">({log.actorRole})</span>
                  </td>
                  <td className="px-4 py-3 text-[#D8D4C9]">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminLayout>
  );
}
