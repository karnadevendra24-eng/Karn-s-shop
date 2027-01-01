import React, { useState } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, ApiError } from '../../lib/api';
import { useRouter } from '../../lib/router';
import type { PublicUser } from '../../shared/types';

export function AdminLoginPage() {
  const { publicInfo, loading, setUser, refreshPublicInfo } = useAuth();
  const { navigate } = useRouter();
  const needsSetup = Boolean(publicInfo?.masterAdminSetupRequired);

  const [displayName, setDisplayName] = useState('Master Admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0A0A0B] text-sm text-[#A19E95]">
        Loading Admin Portal…
      </div>
    );
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, requireAdmin: true }),
      });
      if (!res.user.adminProfile || !res.user.adminProfile.active) {
        setError('This account does not have active admin portal access.');
        return;
      }
      setUser(res.user);
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/admin/bootstrap-claim', {
        method: 'POST',
        body: JSON.stringify({ email, displayName, password, confirmPassword }),
      });
      setUser(res.user);
      await refreshPublicInfo();
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Setup failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0A0A0B] px-4 py-12">
      <div className="w-full max-w-md border border-[#27272A] bg-[#121214] p-8">
        <div className="flex items-center gap-2 text-xs font-medium tracking-[0.14em] text-[#E2C87B]">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>KARN BROTHERS ADMIN</span>
        </div>

        <h1 className="mt-3 font-display text-3xl font-semibold text-[#F5F3EE]">
          {needsSetup ? 'Claim First Master Admin' : 'Admin Sign In'}
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A19E95]">
          {needsSetup
            ? 'Locked single-owner setup. Only the authorized owner email can claim the sole Master Admin account.'
            : 'Locked to the single authorized KARN BROTHERS Master Admin account. Additional admin accounts are disabled and every sign-in is logged.'}
        </p>

        {error && (
          <div role="alert" className="mt-5 border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={needsSetup ? handleClaim : handleLogin} className="mt-6 space-y-4">
          {needsSetup && (
            <div className="space-y-1.5">
              <label htmlFor="admin-name" className="block text-xs font-medium text-[#D8D4C9]">
                Owner display name
              </label>
              <input
                id="admin-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="admin-email" className="block text-xs font-medium text-[#D8D4C9]">
              Admin email address
            </label>
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@karnbrothers.in"
              className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="admin-password" className="block text-xs font-medium text-[#D8D4C9]">
              Password
            </label>
            <div className="relative">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={needsSetup ? 8 : undefined}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={needsSetup ? 'At least 8 characters' : 'Enter password'}
                className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] pl-3.5 pr-11 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-0 top-0 flex h-full w-10 items-center justify-center text-[#A19E95] hover:text-[#F5F3EE]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>

          {needsSetup && (
            <div className="space-y-1.5">
              <label htmlFor="admin-confirm" className="block text-xs font-medium text-[#D8D4C9]">
                Confirm password
              </label>
              <div className="relative">
                <input
                  id="admin-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] pl-3.5 pr-11 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  className="absolute right-0 top-0 flex h-full w-10 items-center justify-center text-[#A19E95] hover:text-[#F5F3EE]"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:opacity-60"
          >
            {busy
              ? 'Processing…'
              : needsSetup
                ? 'Claim Master Admin & Open Console'
                : 'Sign In to Admin Console'}
          </button>
        </form>

        <div className="mt-6 border-t border-[#27272A] pt-4 text-center text-xs text-[#A19E95]">
          <a href="/login" className="hover:text-[#F5F3EE]">
            Return to Customer Sign In
          </a>
        </div>
      </div>
    </div>
  );
}
