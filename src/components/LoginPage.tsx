import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Megaphone,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import type { AdminSession } from '../types.ts';

interface LoginPageProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSuperAdminAuthenticated: (session: AdminSession) => void;
  onSignInWithGoogle: () => Promise<void>;
}

export function LoginPage({
  theme,
  onToggleTheme,
  onSuperAdminAuthenticated,
  onSignInWithGoogle,
}: LoginPageProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState('Root');
  const [password, setPassword] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showBackupPassword, setShowBackupPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authServerUnavailable, setAuthServerUnavailable] = useState(false);
  const [clientViewerAvailable, setClientViewerAvailable] = useState(false);
  const isGitHubPages = window.location.hostname.endsWith('.github.io');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/admin/status')
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to check login status.');
        return (await res.json()) as {
          needsSetup: boolean;
          usernameHint?: string;
          clientViewerAvailable?: boolean;
        };
      })
      .then((data) => {
        if (cancelled) return;
        setNeedsSetup(Boolean(data.needsSetup));
        setClientViewerAvailable(Boolean(data.clientViewerAvailable));
        if (data.usernameHint) setUsername(data.usernameHint);
      })
      .catch(() => {
        if (!cancelled) {
          if (isGitHubPages) {
            setAuthServerUnavailable(true);
          } else {
            setErrorMsg('Unable to reach the authentication server. Please refresh and try again.');
          }
        }
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setErrorMsg('Enter both your username and password.');
      return;
    }

    if (needsSetup && password.length < 6) {
      setErrorMsg('Primary password must be at least 6 characters.');
      return;
    }
    if (needsSetup && backupPassword.trim().length > 0 && backupPassword.trim().length < 6) {
      setErrorMsg('Optional backup password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/auth/admin/setup' : '/api/auth/admin/login';
      const body = needsSetup
        ? {
            username: trimmedUser,
            password,
            backupPassword: backupPassword.trim() || undefined,
          }
        : { username: trimmedUser, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<AdminSession> & {
        error?: string;
      };

      if (
        !res.ok ||
        !data.token ||
        !data.username ||
        (data.role !== 'super_admin' && data.role !== 'client_viewer')
      ) {
        if (res.status === 409 && needsSetup) {
          setNeedsSetup(false);
        } else if (res.status === 409 && !needsSetup) {
          setNeedsSetup(true);
        }
        setErrorMsg(data.error || 'Invalid Super Admin credentials.');
        return;
      }

      onSuperAdminAuthenticated({
        token: data.token,
        username: data.username,
        role: data.role,
        expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 12 * 3600 * 1000,
      });
    } catch {
      if (isGitHubPages) {
        setAuthServerUnavailable(true);
      } else {
        setErrorMsg('Network error while signing in. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setGoogleBusy(true);
    try {
      await onSignInWithGoogle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In was cancelled or blocked.');
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F7FC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 transition-colors duration-200 relative">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="fixed top-4 right-4 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-xs transition-colors cursor-pointer"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-[1.05fr_1fr]">
        {/* Brand showcase column */}
        <div className="bg-[#0A1A36] text-white p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="bg-white rounded-xl p-3 shadow-md border border-white/20">
              <img
                src={`${import.meta.env.BASE_URL}assets/aistudio/image_13594f86.png`}
                alt="MegaPersonals Official Logo"
                className="w-full h-36 sm:h-40 object-contain mx-auto"
              />
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                MegaPersonals Automation
              </p>
              <h1 className="font-display font-bold text-2xl sm:text-3xl text-white mt-1 leading-tight">
                Account Access Portal
              </h1>
              <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                Manage authorized accounts, US city-targeted Women Seeking Men ad queues, tokens, and isolated browser sessions from one dashboard.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-white/10 text-xs text-slate-200">
            <div className="flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Server-verified login &amp; AES-256-GCM encrypted credentials</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Isolated Playwright browser sessions per account</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Megaphone className="w-4 h-4 text-amber-400 shrink-0" />
              <span>All 50 US states &amp; DC Women Seeking Men campaign drafts</span>
            </div>
          </div>
        </div>

        {/* Auth form column */}
        <div className="p-6 sm:p-8 flex flex-col justify-center">
          <div className="space-y-5">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                {needsSetup ? 'First-Time Super Admin Setup' : 'Secure Account Sign In'}
              </div>
              <h2 className="font-display font-bold text-xl text-slate-900 dark:text-white">
                {needsSetup ? 'Set Super Admin Passwords' : 'Welcome back'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {needsSetup
                  ? 'Create your primary password (and optional backup password) for the Super Admin account, or set SUPER_ADMIN_PASSWORDS in Settings → Secrets.'
                  : clientViewerAvailable
                    ? 'Sign in with your Super Admin or client-viewer credentials.'
                    : 'Enter your Super Admin username and password to unlock the dashboard.'}
              </p>
            </div>

            {statusLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>Checking authentication status...</span>
              </div>
            ) : authServerUnavailable ? (
              <div
                role="status"
                className="flex items-start gap-2 text-xs text-blue-800 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-xl px-3.5 py-3"
              >
                <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                  Super Admin sign-in is unavailable on GitHub Pages because it only hosts static
                  files and cannot run the authentication server. Open this app on a server-backed
                  deployment to sign in.
                </span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="admin-username"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-username"
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Root"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    {needsSetup ? 'Primary Password' : 'Password'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={needsSetup ? 'Enter primary password (min 6 chars)' : 'Enter Super Admin password'}
                      className="w-full pl-9 pr-10 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-2 top-1/2 -translate-y-1/2 rounded-lg"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {needsSetup && (
                  <div>
                    <label
                      htmlFor="admin-backup-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Backup Password <span className="font-normal text-slate-400">(Optional)</span>
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="admin-backup-password"
                        type={showBackupPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={backupPassword}
                        onChange={(e) => setBackupPassword(e.target.value)}
                        placeholder="Optional second password"
                        className="w-full pl-9 pr-10 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBackupPassword((v) => !v)}
                        aria-label={showBackupPassword ? 'Hide backup password' : 'Show backup password'}
                        className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-2 top-1/2 -translate-y-1/2 rounded-lg"
                      >
                        {showBackupPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl px-3.5 py-2.5"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#1D74F5] hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl shadow-sm transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {needsSetup ? 'Saving Credentials...' : 'Signing In...'}
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4" />
                      {needsSetup ? 'Save & Sign In as Super Admin' : 'Sign In as Super Admin'}
                    </>
                  )}
                </button>
              </form>
            )}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
              </div>
              <div className="relative flex justify-center text-[11px]">
                <span className="px-2.5 bg-white dark:bg-slate-900 text-slate-400 font-medium">
                  or continue with cloud sync
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={googleBusy}
              onClick={() => void handleGoogleLogin()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-xl transition-colors cursor-pointer disabled:opacity-60"
            >
              {googleBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              )}
              Sign in with Google (Cloud Firestore)
            </button>
          </div>
        </div>
      </div>
      <footer className="mt-4 text-[10px] text-slate-400 dark:text-slate-500">
        system developed by clinton weisei
      </footer>
    </div>
  );
}
