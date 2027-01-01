import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import type { PublicUser } from '../shared/types';

function AuthSplitShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { publicInfo } = useAuth();
  return (
    <div className="grid min-h-screen bg-[#0A0A0B] lg:grid-cols-12">
      <div className="relative hidden overflow-hidden border-r border-[#27272A] lg:col-span-6 lg:block">
        <img
          src={`${import.meta.env.BASE_URL}src/assets/images/hero_editorial_desk_1798718968972.jpg`}
          alt="KARN BROTHERS study editions"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0B] via-[#0A0A0B]/55 to-[#0A0A0B]/35" />
        <div className="absolute inset-x-0 bottom-0 p-12">
          <p className="text-xs font-medium tracking-[0.16em] text-[#E2C87B]">
            {publicInfo?.publisherName || 'KARN BROTHERS PRIVATE LIMITED'}
          </p>
          <h2 className="mt-3 max-w-md font-display text-4xl leading-tight font-semibold text-[#F5F3EE] text-balance">
            Focused editions for serious exam preparation.
          </h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#D8D4C9]">
            Sign in to browse Classes 9 to 12 digital editions, track orders, and download verified eBooks from My Library.
          </p>
        </div>
      </div>

      <div className="flex flex-col justify-between px-6 py-10 sm:px-12 lg:col-span-6 lg:px-16">
        <div className="flex items-center justify-between">
          <Link
            to="/login"
            className="font-display text-lg font-semibold tracking-[0.06em] text-[#F5F3EE]"
          >
            {publicInfo?.storeName || 'KARN BROTHERS'}
          </Link>
          <div className="flex items-center gap-5 text-xs text-[#A19E95]">
            <Link to="/contact" className="hover:text-[#F5F3EE]">
              Support
            </Link>
          </div>
        </div>

        <div className="mx-auto my-12 w-full max-w-md">
          <h1 className="font-display text-3xl font-semibold text-[#F5F3EE]">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#A19E95]">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#27272A] pt-5 text-xs text-[#A19E95]">
          <span>© {new Date().getFullYear()} {publicInfo?.publisherName || 'KARN BROTHERS PRIVATE LIMITED'}</span>
          <Link to="/terms" className="hover:text-[#F5F3EE]">Terms</Link>
          <Link to="/privacy" className="hover:text-[#F5F3EE]">Privacy</Link>
          <Link to="/refund-policy" className="hover:text-[#F5F3EE]">Refund</Link>
          <Link to="/admin/login" className="hover:text-[#E2C87B]">Admin</Link>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { setUser } = useAuth();
  const { navigate } = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setUser(res.user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthSplitShell
      title="Sign in to your account"
      subtitle="Customer sign-in is required to view the catalog, place orders, and open My Library."
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error && (
          <div role="alert" className="border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-300">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <label htmlFor="login-email" className="block text-xs font-medium text-[#D8D4C9]">
            Email address
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="student@example.com"
            className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="block text-xs font-medium text-[#D8D4C9]">
              Website password
            </label>
            <Link to="/forgot-password" className="text-xs text-[#E2C87B] hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPwd ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 pr-11 text-sm text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#A19E95] hover:text-[#F5F3EE]"
            >
              {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:opacity-60"
        >
          <span>{busy ? 'Signing in…' : 'Sign In'}</span>
          {!busy && <ArrowRight className="h-4 w-4" />}
        </button>

        <p className="text-center text-sm text-[#A19E95]">
          New to KARN BROTHERS?{' '}
          <Link to="/signup" className="font-medium text-[#E2C87B] hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthSplitShell>
  );
}

export function SignupPage() {
  const { setUser } = useAuth();
  const { navigate } = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [verificationInfo, setVerificationInfo] = useState<{
    token: string | null;
    note: string | null;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch<{
        user: PublicUser;
        emailVerificationRequired: boolean;
        emailNotice: string | null;
        previewVerificationToken: string | null;
      }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          displayName: displayName.trim() || undefined,
          email,
          password,
          confirmPassword,
        }),
      });
      setUser(res.user);
      if (res.emailVerificationRequired && !res.user.emailVerified) {
        setVerificationInfo({
          token: res.previewVerificationToken,
          note: res.emailNotice,
        });
      } else {
        navigate('/', { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVerify = async () => {
    if (!verificationInfo?.token) return;
    setBusy(true);
    try {
      await apiFetch('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verificationInfo.token }),
      });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthSplitShell
      title="Create your account"
      subtitle="Choose a new password specifically for this website. Never enter your email account password."
    >
      {verificationInfo ? (
        <div className="space-y-4 border border-[#C9A44C]/35 bg-[#121214] p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-[#E2C87B]">
            <CheckCircle2 className="h-4 w-4" />
            <span>Account created — email verification enabled</span>
          </div>
          <p className="text-xs leading-relaxed text-[#A19E95]">
            {verificationInfo.note || 'Please verify your email address before placing orders.'}
          </p>
          {verificationInfo.token && (
            <button
              type="button"
              onClick={handleConfirmVerify}
              disabled={busy}
              className="min-h-[40px] w-full bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
            >
              Verify Email Now (Preview Adapter)
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/', { replace: true })}
            className="min-h-[40px] w-full border border-[#27272A] px-4 text-xs font-medium text-[#F5F3EE] hover:border-[#A19E95]"
          >
            Continue to Store
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error && (
            <div role="alert" className="border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-300">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="signup-name" className="block text-xs font-medium text-[#D8D4C9]">
              Full name <span className="text-[#6B6861]">(optional)</span>
            </label>
            <input
              id="signup-name"
              type="text"
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="signup-email" className="block text-xs font-medium text-[#D8D4C9]">
              Email address
            </label>
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@example.com"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="signup-password" className="block text-xs font-medium text-[#D8D4C9]">
              Create website password
            </label>
            <input
              id="signup-password"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="signup-confirm" className="block text-xs font-medium text-[#D8D4C9]">
              Confirm password
            </label>
            <input
              id="signup-confirm"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] placeholder:text-[#6B6861] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863] disabled:opacity-60"
          >
            <span>{busy ? 'Creating account…' : 'Create Account'}</span>
            {!busy && <ArrowRight className="h-4 w-4" />}
          </button>

          <p className="text-center text-sm text-[#A19E95]">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-[#E2C87B] hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      )}
    </AuthSplitShell>
  );
}

export function ForgotPasswordPage() {
  const [step, setStep] = useState<'REQUEST' | 'RESET' | 'DONE'>('REQUEST');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [providerNote, setProviderNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{
        message: string;
        smtpConfigured: boolean;
        providerNote: string;
        previewResetToken: string | null;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMessage(res.message);
      setProviderNote(res.providerNote);
      if (res.previewResetToken) {
        setToken(res.previewResetToken);
      }
      setStep('RESET');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to process request.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password, confirmPassword }),
      });
      setMessage(res.message);
      setStep('DONE');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid or expired reset token.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthSplitShell
      title="Reset your password"
      subtitle="Enter your registered email address to receive a password reset token."
    >
      {error && (
        <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-300">
          {error}
        </div>
      )}

      {step === 'REQUEST' && (
        <form onSubmit={handleRequest} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="forgot-email" className="block text-xs font-medium text-[#D8D4C9]">
              Registered email address
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@example.com"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] hover:bg-[#D8B863] disabled:opacity-60"
          >
            {busy ? 'Preparing reset…' : 'Send Reset Instructions'}
          </button>
          <p className="text-center text-sm text-[#A19E95]">
            <Link to="/login" className="text-[#E2C87B] hover:underline">
              Back to sign in
            </Link>
          </p>
        </form>
      )}

      {step === 'RESET' && (
        <form onSubmit={handleReset} className="space-y-4">
          <div className="border border-[#27272A] bg-[#121214] p-3.5 text-xs leading-relaxed text-[#D8D4C9]">
            <p>{message}</p>
            {providerNote && (
              <p className="mt-2 text-[#A19E95]">{providerNote}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="reset-token" className="block text-xs font-medium text-[#D8D4C9]">
              Reset token
            </label>
            <input
              id="reset-token"
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste your reset token"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 font-mono text-xs text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="reset-new-password" className="block text-xs font-medium text-[#D8D4C9]">
              New password
            </label>
            <input
              id="reset-new-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="reset-confirm-password" className="block text-xs font-medium text-[#D8D4C9]">
              Confirm new password
            </label>
            <input
              id="reset-confirm-password"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="min-h-[44px] w-full border border-[#27272A] bg-[#121214] px-3.5 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] hover:bg-[#D8B863] disabled:opacity-60"
          >
            {busy ? 'Updating password…' : 'Reset Password'}
          </button>
        </form>
      )}

      {step === 'DONE' && (
        <div className="space-y-4 border border-[#27272A] bg-[#121214] p-5">
          <p className="text-sm text-[#F5F3EE]">{message}</p>
          <Link
            to="/login"
            className="flex min-h-[44px] w-full items-center justify-center bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
          >
            Sign In Now
          </Link>
        </div>
      )}
    </AuthSplitShell>
  );
}
