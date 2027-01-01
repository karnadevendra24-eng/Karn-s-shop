import React, { useState } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { formatDateTimeIn } from '../shared/pricing';
import type { PublicUser } from '../shared/types';

export function ProfilePage() {
  const { user, publicInfo, setUser, logout } = useAuth();
  const { navigate } = useRouter();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName }),
      });
      setUser(res.user);
      setNotice('Profile updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestVerify = async () => {
    setNotice('');
    setError('');
    try {
      const res = await apiFetch<{ previewVerificationToken: string | null; providerNote: string }>(
        '/api/auth/request-verification',
        { method: 'POST' }
      );
      if (res.previewVerificationToken) {
        await apiFetch('/api/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({ token: res.previewVerificationToken }),
        });
        setUser(user ? { ...user, emailVerified: true } : null);
        setNotice('Email verified successfully.');
      } else {
        setNotice(res.providerNote);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not request verification.');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="border-b border-[#27272A] pb-6">
          <h1 className="font-display text-3xl font-semibold text-[#F5F3EE]">Account Profile</h1>
          <p className="mt-1.5 text-sm text-[#A19E95]">
            Manage your personal details and session security.
          </p>
        </div>

        <div className="mt-8 space-y-6">
          <form onSubmit={handleSave} className="space-y-4 border border-[#27272A] bg-[#121214] p-6">
            {notice && <p className="text-xs text-emerald-400">{notice}</p>}
            {error && <p className="text-xs text-rose-400">{error}</p>}

            <div className="space-y-1.5">
              <label htmlFor="profile-email" className="block text-xs font-medium text-[#A19E95]">
                Email address (account identifier)
              </label>
              <input
                id="profile-email"
                type="email"
                value={user?.email || ''}
                disabled
                className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#A19E95]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="profile-name" className="block text-xs font-medium text-[#D8D4C9]">
                Display name
              </label>
              <input
                id="profile-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#27272A] pt-4 text-xs text-[#A19E95]">
              <span>
                Email status:{' '}
                <strong className={user?.emailVerified ? 'text-emerald-400' : 'text-amber-400'}>
                  {user?.emailVerified ? 'Verified' : 'Unverified'}
                </strong>
              </span>
              {!user?.emailVerified && (
                <button
                  type="button"
                  onClick={handleRequestVerify}
                  className="font-medium text-[#E2C87B] hover:underline"
                >
                  Verify email
                </button>
              )}
            </div>

            <div className="text-xs text-[#A19E95]">
              Member since {formatDateTimeIn(user?.createdAt)}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863] disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </form>

          {(user?.adminProfile?.active || publicInfo?.masterAdminSetupRequired) && (
            <div className="flex flex-wrap items-center justify-between gap-4 border border-[#C9A44C]/40 bg-[#121214] p-6">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-[#E2C87B]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {user?.adminProfile?.active ? 'Admin Console' : 'Claim Master Admin'}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-[#A19E95]">
                  {user?.adminProfile?.active
                    ? 'Manage eBooks, covers, UPI QR settings, and payment approvals live.'
                    : 'One-time setup: claim ownership of the Admin Console for this store.'}
                </p>
              </div>
              <Link
                to={user?.adminProfile?.active ? '/admin' : '/admin/login'}
                className="inline-flex min-h-[40px] items-center bg-[#C9A44C] px-5 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
              >
                {user?.adminProfile?.active ? 'Open Admin Panel' : 'Set Up Admin'}
              </Link>
            </div>
          )}

          <div className="flex items-center justify-between border border-[#27272A] bg-[#121214] p-6">
            <div>
              <p className="text-sm font-medium text-[#F5F3EE]">Sign out</p>
              <p className="mt-0.5 text-xs text-[#A19E95]">
                Ends your current browser session securely.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[40px] items-center gap-2 border border-[#27272A] px-4 text-xs font-medium text-[#F5F3EE] hover:border-rose-500 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </CustomerLayout>
  );
}
