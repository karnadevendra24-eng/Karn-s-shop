import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Trash2, Upload } from 'lucide-react';
import { AdminLayout } from '../../components/AdminLayout';
import { ConfirmModal } from '../../components/ConfirmModal';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, ApiError } from '../../lib/api';
import { formatDateTimeIn, isUpiPaymentConfigured, isValidUpiId } from '../../shared/pricing';
import type { StoreSettings } from '../../shared/types';

export function AdminUpiSettingsPage() {
  const { refreshPublicInfo } = useAuth();
  const [savedSettings, setSavedSettings] = useState<StoreSettings | null>(null);
  const [canManageUpi, setCanManageUpi] = useState(false);

  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [upiNotePrefix, setUpiNotePrefix] = useState('KBORDER');
  const [upiDeepLinkEnabled, setUpiDeepLinkEnabled] = useState(true);

  const [pendingQrFile, setPendingQrFile] = useState<File | null>(null);
  const [pendingQrPreviewUrl, setPendingQrPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmRemoveQr, setConfirmRemoveQr] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        settings: StoreSettings;
        canManageUpi: boolean;
      }>('/api/admin/settings');
      setSavedSettings(res.settings);
      setCanManageUpi(res.canManageUpi);
      setUpiId(res.settings.upiId || '');
      setPayeeName(res.settings.payeeName || '');
      setUpiNotePrefix(res.settings.upiNotePrefix || 'KBORDER');
      setUpiDeepLinkEnabled(Boolean(res.settings.upiDeepLinkEnabled));
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load UPI settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!pendingQrFile) {
      setPendingQrPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(pendingQrFile);
    setPendingQrPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [pendingQrFile]);

  const savedConfigured = isUpiPaymentConfigured(savedSettings);
  const previewQrUrl = pendingQrPreviewUrl || savedSettings?.upiQrImageUrl || null;
  const trimmedUpiId = upiId.trim();
  const upiIdValid = trimmedUpiId === '' || isValidUpiId(trimmedUpiId);
  const payeeValid = payeeName.trim().length >= 2;
  const draftConfigured = Boolean(previewQrUrl && isValidUpiId(trimmedUpiId) && payeeValid);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSettings) return false;
    return (
      Boolean(pendingQrFile) ||
      upiId !== (savedSettings.upiId || '') ||
      payeeName !== (savedSettings.payeeName || '') ||
      upiNotePrefix !== (savedSettings.upiNotePrefix || 'KBORDER') ||
      upiDeepLinkEnabled !== Boolean(savedSettings.upiDeepLinkEnabled)
    );
  }, [savedSettings, pendingQrFile, upiId, payeeName, upiNotePrefix, upiDeepLinkEnabled]);

  const missingItems = useMemo(() => {
    const items: string[] = [];
    if (!savedSettings?.upiQrImageUrl) items.push('Upload the official UPI QR code image');
    if (!savedSettings?.upiId || !isValidUpiId(savedSettings.upiId)) items.push('Enter a valid UPI ID');
    if (!savedSettings?.payeeName || savedSettings.payeeName.trim().length < 2) items.push('Enter the payee name');
    return items;
  }, [savedSettings]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    setNotice('');
    const file = e.target.files?.[0] || null;
    if (!file) return;

    const allowedTypes = new Set([
      'image/png',
      'image/x-png',
      'image/jpeg',
      'image/jpg',
      'image/pjpeg',
      'image/webp',
      '',
    ]);
    const allowedExt = /\.(png|jpe?g|webp)$/i.test(file.name);
    if (!allowedTypes.has((file.type || '').toLowerCase()) && !allowedExt) {
      setError('Only PNG, JPG, JPEG, or WebP QR code images are supported.');
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('QR code image must be 10 MB or smaller.');
      e.target.value = '';
      return;
    }
    setPendingQrFile(file);
    e.target.value = '';
  };

  const handleDiscard = () => {
    if (!savedSettings) return;
    setUpiId(savedSettings.upiId || '');
    setPayeeName(savedSettings.payeeName || '');
    setUpiNotePrefix(savedSettings.upiNotePrefix || 'KBORDER');
    setUpiDeepLinkEnabled(Boolean(savedSettings.upiDeepLinkEnabled));
    setPendingQrFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setError('');
    setNotice('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!upiIdValid) {
      setError('Please enter a valid UPI ID (for example: name@ybl or merchant@okaxis).');
      return;
    }

    setSaving(true);
    try {
      if (pendingQrFile) {
        const fd = new FormData();
        fd.append('qr', pendingQrFile);
        await apiFetch('/api/admin/settings/upi/qr', {
          method: 'POST',
          body: fd,
        });
      }

      const res = await apiFetch<{ settings: StoreSettings; paymentConfigured: boolean }>(
        '/api/admin/settings/upi',
        {
          method: 'PUT',
          body: JSON.stringify({
            upiId: trimmedUpiId,
            payeeName: payeeName.trim(),
            upiNotePrefix: upiNotePrefix.trim() || 'KBORDER',
            upiDeepLinkEnabled,
          }),
        }
      );

      setSavedSettings(res.settings);
      setPendingQrFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refreshPublicInfo();
      setNotice(
        res.paymentConfigured
          ? 'UPI settings saved. Live checkout is now active and accepting manual UPI payment submissions.'
          : 'UPI details saved. Customer payments remain paused (“Payment setup pending”) until QR code, valid UPI ID, and payee name are all set.'
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save UPI settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveQr = async () => {
    setConfirmRemoveQr(false);
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: StoreSettings }>('/api/admin/settings/upi/qr', {
        method: 'DELETE',
      });
      setSavedSettings(res.settings);
      setPendingQrFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refreshPublicInfo();
      setNotice('UPI QR code removed. Store checkout now shows “Payment setup pending” until a new QR code is saved.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove QR image.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout
      title="UPI Settings"
      subtitle="Upload or replace the official UPI QR code, update payee details, preview before saving, and go live immediately."
    >
      {error && (
        <div role="alert" className="mb-5 border border-rose-500/40 bg-rose-950/20 p-3.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-5 border border-emerald-500/40 bg-emerald-950/20 p-3.5 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="h-72 animate-pulse bg-[#121214]" />
      ) : !canManageUpi ? (
        <div className="border border-[#27272A] bg-[#121214] p-6 text-sm text-[#A19E95]">
          Only the Master Admin or Order Admins explicitly granted the <span className="font-mono text-[#E2C87B]">MANAGE_UPI_SETTINGS</span> permission can modify UPI payment settings.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Live Status Banner */}
          <div
            className={`border p-5 ${
              savedConfigured
                ? 'border-emerald-500/40 bg-emerald-950/15'
                : 'border-amber-500/40 bg-[#121214]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                {savedConfigured ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
                )}
                <div>
                  <p
                    className={`text-xs font-semibold tracking-[0.12em] uppercase ${
                      savedConfigured ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {savedConfigured ? 'Live — Accepting Manual UPI Payments' : 'Payment setup pending'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#D8D4C9]">
                    {savedConfigured
                      ? 'Customers can view your uploaded QR code, copy your UPI ID, and submit UTR references for manual admin verification.'
                      : 'Customer checkout currently displays “Payment setup pending” and does not accept payment submissions until all items below are saved.'}
                  </p>
                  {!savedConfigured && missingItems.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#A19E95]">
                      {missingItems.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              {savedSettings?.updatedAt && (
                <p className="text-[11px] text-[#6B6861]">
                  Last updated {formatDateTimeIn(savedSettings.updatedAt)}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-8 lg:grid-cols-12">
            {/* Configuration Form */}
            <form onSubmit={handleSave} className="space-y-5 border border-[#27272A] bg-[#121214] p-6 lg:col-span-7">
              <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                Payment Details &amp; QR Upload
              </h2>

              <div className="space-y-1.5">
                <label htmlFor="upi-qr-input" className="block text-xs font-medium text-[#D8D4C9]">
                  UPI QR Code Image <span className="text-[#6B6861]">(PNG, JPG, WebP · max 10 MB)</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label
                    htmlFor="upi-qr-input"
                    className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 border border-[#C9A44C]/60 bg-[#0A0A0B] px-4 text-xs font-medium text-[#E2C87B] transition-colors hover:border-[#C9A44C] hover:bg-[#18181B]"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {pendingQrFile
                        ? 'Change Selected QR'
                        : savedSettings?.upiQrImageUrl
                          ? 'Replace QR Code Image'
                          : 'Upload QR Code Image'}
                    </span>
                  </label>
                  <input
                    ref={fileInputRef}
                    id="upi-qr-input"
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    onChange={handleFileSelect}
                    className="sr-only"
                  />

                  {pendingQrFile && (
                    <span className="truncate text-xs text-amber-300">
                      Previewing: {pendingQrFile.name}
                    </span>
                  )}

                  {savedSettings?.upiQrImageUrl && !pendingQrFile && (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveQr(true)}
                      disabled={saving}
                      className="inline-flex min-h-[42px] items-center gap-1.5 border border-[#27272A] px-3 text-xs text-rose-300 hover:border-rose-500/50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove QR</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#6B6861]">
                  Selecting an image previews it on the right without going live. Click “Save UPI Settings” to publish the change immediately.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="upi-id-input" className="block text-xs font-medium text-[#D8D4C9]">
                  UPI ID
                </label>
                <input
                  id="upi-id-input"
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="e.g., name@ybl or merchant@okaxis"
                  className={`min-h-[44px] w-full border bg-[#0A0A0B] px-3.5 font-mono text-sm text-[#F5F3EE] focus:outline-none ${
                    upiIdValid ? 'border-[#27272A] focus:border-[#C9A44C]' : 'border-rose-500'
                  }`}
                />
                {!upiIdValid && (
                  <p className="text-[11px] text-rose-400">
                    Enter a valid UPI ID format (for example: name@bank).
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="payee-name-input" className="block text-xs font-medium text-[#D8D4C9]">
                  Payee Name
                </label>
                <input
                  id="payee-name-input"
                  type="text"
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="Name shown in your UPI app (e.g., Mina Devi or KARN BROTHERS)"
                  className="min-h-[44px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="note-prefix-input" className="block text-xs font-medium text-[#D8D4C9]">
                    Transaction Note Prefix
                  </label>
                  <input
                    id="note-prefix-input"
                    type="text"
                    value={upiNotePrefix}
                    onChange={(e) => setUpiNotePrefix(e.target.value)}
                    placeholder="KBORDER"
                    className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 font-mono text-xs text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-[#D8D4C9]">
                    <input
                      type="checkbox"
                      checked={upiDeepLinkEnabled}
                      onChange={(e) => setUpiDeepLinkEnabled(e.target.checked)}
                      className="accent-[#C9A44C]"
                    />
                    <span>Show “Open UPI App” button</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-[#27272A] pt-5">
                <button
                  type="submit"
                  disabled={saving || !upiIdValid}
                  className="min-h-[44px] bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save UPI Settings'}
                </button>
                {hasUnsavedChanges && (
                  <button
                    type="button"
                    onClick={handleDiscard}
                    disabled={saving}
                    className="min-h-[44px] border border-[#27272A] px-4 text-xs text-[#D8D4C9] hover:border-[#6B6861] disabled:opacity-50"
                  >
                    Discard Unsaved Changes
                  </button>
                )}
              </div>
            </form>

            {/* Live Preview Card */}
            <aside className="border border-[#27272A] bg-[#121214] p-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-[#E2C87B] uppercase">
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Customer Preview</span>
                </div>
                {hasUnsavedChanges && (
                  <span className="text-[11px] font-medium text-amber-400">Unsaved preview</span>
                )}
              </div>

              {previewQrUrl ? (
                <div className="mt-5 space-y-4">
                  <div className="flex justify-center border border-[#27272A] bg-[#0A0A0B] p-2">
                    <img
                      src={previewQrUrl}
                      alt="UPI QR code preview"
                      className="max-h-80 w-auto max-w-full object-contain"
                    />
                  </div>
                  <dl className="space-y-2.5 border-t border-[#27272A] pt-4 text-xs">
                    <div>
                      <dt className="text-[#A19E95]">Payee Name</dt>
                      <dd className="mt-0.5 font-medium text-[#F5F3EE]">
                        {payeeName.trim() || <span className="text-amber-400">Missing payee name</span>}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#A19E95]">UPI ID</dt>
                      <dd className="mt-0.5 font-mono text-[#F5F3EE]">
                        {trimmedUpiId ? (
                          upiIdValid ? (
                            trimmedUpiId
                          ) : (
                            <span className="text-rose-400">{trimmedUpiId} (invalid format)</span>
                          )
                        ) : (
                          <span className="text-amber-400">Missing UPI ID</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                  <p
                    className={`border-t border-[#27272A] pt-3 text-[11px] ${
                      draftConfigured ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {draftConfigured
                      ? hasUnsavedChanges
                        ? 'Ready to go live once you click Save UPI Settings.'
                        : 'This matches what customers currently see at checkout.'
                      : 'Complete the missing UPI ID and/or payee name before payments can go live.'}
                  </p>
                </div>
              ) : (
                <div className="mt-5 flex min-h-[260px] flex-col items-center justify-center border border-dashed border-[#27272A] bg-[#0A0A0B] p-6 text-center">
                  <AlertCircle className="h-6 w-6 text-amber-400" aria-hidden="true" />
                  <p className="mt-3 text-sm font-medium text-[#F5F3EE]">Payment setup pending</p>
                  <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#A19E95]">
                    Upload your UPI QR code image to preview how it will appear to customers before saving.
                  </p>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmRemoveQr}
        title="Remove saved UPI QR code?"
        message="Removing the QR code immediately pauses customer checkout and payment submissions (“Payment setup pending”) until a new QR code is uploaded and saved."
        confirmLabel="Remove QR Code"
        destructive
        onConfirm={handleRemoveQr}
        onCancel={() => setConfirmRemoveQr(false)}
      />
    </AdminLayout>
  );
}
