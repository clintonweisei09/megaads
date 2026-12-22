import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  CloudUpload,
  Database,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { StatCards } from './components/StatCards.tsx';
import { AccountCreationPanel } from './components/AccountCreationPanel.tsx';
import { AccountsTable } from './components/AccountsTable.tsx';
import { QuickFeaturesPanel } from './components/QuickFeaturesPanel.tsx';
import {
  DeleteAccountModal,
  EditAccountModal,
  ViewAccountModal,
} from './components/AccountModals.tsx';
import { BrowserSessionModal } from './components/BrowserSessionModal.tsx';
import { BulkImportModal } from './components/BulkImportModal.tsx';
import { LoginModal } from './components/LoginModal.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { AdvertisementManagerPage } from './components/AdvertisementManagerPage.tsx';
import { TokenManagementPage } from './components/TokenManagementPage.tsx';
import { HistoryPage } from './components/HistoryPage.tsx';
import {
  HelpPage,
  ReportsPage,
  SettingsPage,
} from './components/SettingsReportsHelp.tsx';
import { useWorkspaceData } from './hooks/useWorkspaceData.ts';
import type {
  AdminSession,
  AccountStatus,
  AdvertisementRecord,
  BrowserSessionRecord,
  DefaultAccountProfile,
  ManagedAccount,
  NavSection,
} from './types.ts';
import { computeAccountStats } from './utils/accountLogic.ts';

const SECTION_TITLES: Record<NavSection, { title: string; accent?: string; subtitle: string }> = {
  dashboard: {
    title: 'Account Automation',
    accent: 'Dashboard',
    subtitle: 'Create · Manage · Launch Your Accounts',
  },
  accounts: {
    title: 'Accounts',
    subtitle: 'Search, inspect, edit, and launch isolated browser sessions per account',
  },
  'account-creation': {
    title: 'Account Creation',
    subtitle: 'Authorized account provisioning queue and validation workflow',
  },
  advertisements: {
    title: 'Advertisement Manager',
    subtitle: 'Prepare US regional drafts and manage manual publishing workflows',
  },
  history: {
    title: 'History',
    subtitle: 'Browser session lifecycle and operator audit logs',
  },
  tokens: {
    title: 'Token Management',
    subtitle: 'Track authorized API credential references, quotas, and expiration',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Workspace defaults, Playwright timeout, and credential masking controls',
  },
  reports: {
    title: 'Reports',
    subtitle: 'Aggregated account verification, advertisement, and quota summary',
  },
  help: {
    title: 'Help',
    subtitle: 'Operator workflow documentation and compliance safeguards',
  },
};

function WorkspaceApp() {
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const {
    user,
    authReady,
    loading,
    errorBanner,
    setErrorBanner,
    signInWithGoogle,
    logOut,
    accounts,
    sessions,
    ads,
    postingHistory,
    tokens,
    logs,
    settings,
    demoAccountCount,
    localPendingSync,
    syncingLocal,
    syncLocalWorkspaceToCloud,
    dismissLocalSyncPrompt,
    refreshWorkspace,
    loadDemoRecordsToCloud,
    clearDemoRecords,
    provisionAccounts,
    importAccountsBulk,
    bulkUpdateAccountStatus,
    bulkDeleteAccounts,
    bulkUpdateAdStatus,
    bulkDeleteAds,
    revealPasswords,
    updateAccountRecord,
    adjustAccountTokens,
    deleteAccountRecord,
    openBrowserForAccount,
    refreshBrowserSession,
    interactBrowserSession,
    closeBrowserSession,
    saveAdvertisement,
    deleteAdvertisement,
    recordManualPublish,
    markAdPublished,
    createTokenReference,
    revokeTokenReference,
    saveSettings,
  } = useWorkspaceData(adminSession);

  const loadDefaultAccountProfile = useCallback(async (): Promise<DefaultAccountProfile> => {
    if (adminSession?.role !== 'super_admin') {
      throw new Error('Super Admin access is required to load default account credentials.');
    }

    const response = await fetch('/api/admin/account-defaults', {
      headers: { Authorization: `Bearer ${adminSession.token}` },
      cache: 'no-store',
    });
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error('Could not read the default account settings response.');
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('The default account settings response is invalid.');
    }

    const data = payload as Record<string, unknown>;
    if (!response.ok) {
      throw new Error(
        typeof data['error'] === 'string'
          ? data['error']
          : 'Could not load default account credentials.',
      );
    }
    if (
      typeof data['username'] !== 'string' ||
      typeof data['email'] !== 'string' ||
      typeof data['password'] !== 'string'
    ) {
      throw new Error('The default account settings are incomplete.');
    }

    return {
      username: data['username'],
      email: data['email'],
      password: data['password'],
    };
  }, [adminSession]);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('mp_theme_mode');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('mp_theme_mode', theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<AccountStatus | 'All'>('All');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [viewingAccount, setViewingAccount] = useState<ManagedAccount | null>(null);
  const [editingAccount, setEditingAccount] = useState<ManagedAccount | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<ManagedAccount | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  useEffect(() => {
    if (!adminSession) return;
    const remainingMs = adminSession.expiresAt - Date.now();
    if (remainingMs <= 0) {
      setAdminSession(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setAdminSession(null);
    }, Math.min(remainingMs, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [adminSession]);

  const [browserModalOpen, setBrowserModalOpen] = useState(false);
  const [activeSession, setActiveSession] = useState<BrowserSessionRecord | null>(null);
  const [activeBrowserAccount, setActiveBrowserAccount] = useState<ManagedAccount | null>(null);
  const [queuedAdId, setQueuedAdId] = useState<string | undefined>(undefined);
  const [launchingBrowser, setLaunchingBrowser] = useState(false);
  const [browserLaunchError, setBrowserLaunchError] = useState<string | null>(null);

  const stats = useMemo(() => computeAccountStats(accounts), [accounts]);
  const activeSessionsCount = useMemo(
    () => sessions.filter((s) => s.sessionStatus !== 'Closed').length,
    [sessions],
  );

  const handleOpenBrowser = async (account: ManagedAccount, queuedAd?: AdvertisementRecord) => {
    setQueuedAdId(queuedAd?.id);
    setBrowserModalOpen(true);
    setActiveSession(null);
    setActiveBrowserAccount(account);
    setBrowserLaunchError(null);
    setLaunchingBrowser(true);
    try {
      const sess = await openBrowserForAccount(account);
      setActiveSession(sess);
    } catch (error) {
      setBrowserLaunchError(
        error instanceof Error ? error.message : 'Unable to launch isolated browser.',
      );
    } finally {
      setLaunchingBrowser(false);
    }
  };

  const handleAutoLoginLatest = () => {
    const target = accounts.find((a) => a.accountStatus === 'Active') ?? accounts[0];
    if (target) {
      const linkedAd = ads.find((a) => a.accountId === target.id);
      void handleOpenBrowser(target, linkedAd);
    }
  };

  const handleRefreshSession = async (session: BrowserSessionRecord) => {
    const updated = await refreshBrowserSession(session);
    setActiveSession(updated);
    return updated;
  };

  const handleInteractSession = async (
    session: BrowserSessionRecord,
    action: Parameters<typeof interactBrowserSession>[1],
  ) => {
    const updated = await interactBrowserSession(session, action);
    setActiveSession(updated);
    return updated;
  };

  const handleSignIn = async () => {
    setErrorBanner(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      setErrorBanner(
        error instanceof Error ? error.message : 'Google Sign-In was cancelled or blocked.',
      );
    }
  };

  const handleSignOut = async () => {
    const activeToken = adminSession?.token;
    setAdminSession(null);
    setLoginModalOpen(false);
    if (activeToken) {
      fetch('/api/auth/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeToken}` },
      }).catch(() => undefined);
    }
    if (user) {
      await logOut();
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '#',
      'Username',
      'Platform',
      'Gmail Address',
      'MegaPersonals Email',
      'Unlimited Token',
      'IP Address',
      'Account Status',
      'Verification Status',
      'Created Date',
    ];
    const rows = accounts.map((acc) => [
      acc.accountNumber,
      acc.username,
      acc.platform,
      acc.gmailAddress,
      acc.megaEmail,
      acc.generatedToken,
      acc.associatedIp,
      acc.accountStatus,
      acc.verificationStatus,
      new Date(acc.createdAtMs).toISOString(),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'megapersonals-accounts-export.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const headerInfo = SECTION_TITLES[activeSection];

  if (!authReady && !adminSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F7FC] dark:bg-slate-950 text-slate-600 dark:text-slate-300 transition-colors duration-200">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
          <span>Loading MegaPersonals Automation...</span>
        </div>
      </div>
    );
  }

  if (!adminSession && !user) {
    return (
      <LoginPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onSuperAdminAuthenticated={setAdminSession}
        onSignInWithGoogle={async () => {
          setErrorBanner(null);
          await signInWithGoogle();
        }}
      />
    );
  }

  if (adminSession?.role === 'client_viewer') {
    return (
      <div className="min-h-screen bg-[#F3F7FC] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-lg">Client Account Review</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Saved account details · Passwords are masked until revealed
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs text-slate-600 dark:text-slate-300">
              {adminSession.username} · Client Viewer
            </span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>
        <main className="p-3 sm:p-5 lg:p-6 max-w-[1600px] mx-auto space-y-4">
          {errorBanner && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {errorBanner}
            </div>
          )}
          <AccountsTable
            accounts={accounts}
            loading={loading}
            rowsPerPage={settings.rowsPerPage}
            maskByDefault
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            onRefresh={() => void refreshWorkspace()}
            onRevealPasswords={revealPasswords}
            onOpenBrowser={() => undefined}
            onViewDetails={() => undefined}
            onEdit={() => undefined}
            onDelete={() => undefined}
            readOnly
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F3F7FC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        accountCount={accounts.length}
        adCount={ads.length}
        activeSessionsCount={activeSessionsCount}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4 transition-colors duration-200">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-lg sm:text-xl text-slate-900 dark:text-white truncate">
                {headerInfo.title}{' '}
                {headerInfo.accent && (
                  <span className="text-rose-600 dark:text-rose-400">{headerInfo.accent}</span>
                )}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                {headerInfo.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 text-slate-600 dark:text-amber-300 hover:text-blue-600 dark:hover:text-amber-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('history')}
              aria-label={`View recent activity logs (${logs.length})`}
              className="relative p-2 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {logs.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                  {Math.min(99, logs.length)}
                </span>
              )}
            </button>

            {user ? (
              <>
                {accounts.length === 0 && !loading && (
                  <button
                    type="button"
                    onClick={() => void loadDemoRecordsToCloud()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg whitespace-nowrap"
                  >
                    <Database className="w-3.5 h-3.5" />
                    Load DEMO Records
                  </button>
                )}
                <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-lg">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="max-w-[160px] truncate font-medium">{user.email}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <div className="hidden md:flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1.5 rounded-lg">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{adminSession?.username ?? 'Root'} · Super Admin</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLoginModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg whitespace-nowrap shadow-xs cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Connect Cloud Sync
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-5 lg:p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {errorBanner && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-xl px-4 py-3 text-sm"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                {errorBanner}
              </span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-xs font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {user && (localPendingSync.accounts > 0 || localPendingSync.ads > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-950 dark:text-blue-100 rounded-xl px-4 py-3 text-sm">
              <div className="flex items-center gap-2.5">
                <CloudUpload className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>
                  Found{' '}
                  <strong>
                    {localPendingSync.accounts} local account(s)
                  </strong>{' '}
                  and <strong>{localPendingSync.ads} local ad(s)</strong> on this device. Sync them securely to your encrypted cloud workspace?
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={syncingLocal}
                  onClick={() => void syncLocalWorkspaceToCloud()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg"
                >
                  {syncingLocal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5" />
                  )}
                  {syncingLocal ? 'Syncing...' : 'Sync to Cloud'}
                </button>
                <button
                  type="button"
                  onClick={dismissLocalSyncPrompt}
                  className="px-2.5 py-1.5 text-xs font-medium text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {activeSection === 'dashboard' && (
            <>
              <AccountCreationPanel
                defaultPlatform={settings.defaultPlatform}
                tokens={tokens}
                ads={ads}
                isAuthenticated={Boolean(user || adminSession)}
                onProvision={provisionAccounts}
                onOpenAutoLoginBrowser={handleAutoLoginLatest}
                onOpenBrowserForAccount={(acc, ad) => void handleOpenBrowser(acc, ad)}
                onOpenAdManager={() => setActiveSection('advertisements')}
                onOpenBulkImport={() => setBulkImportOpen(true)}
                onLoadDefaultAccountProfile={
                  adminSession?.role === 'super_admin' ? loadDefaultAccountProfile : undefined
                }
                hasAccounts={accounts.length > 0}
                compact
                sharedStorage={adminSession?.role === 'super_admin'}
              />

              <StatCards stats={stats} loading={loading} />

              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_196px] gap-4 items-start">
                <div className="min-w-0">
                  <AccountsTable
                    accounts={accounts}
                    loading={loading}
                    rowsPerPage={settings.rowsPerPage}
                    maskByDefault={settings.maskPasswordsByDefault}
                    statusFilter={statusFilter}
                    onStatusFilterChange={setStatusFilter}
                    searchInputRef={searchInputRef}
                    onRefresh={() => void refreshWorkspace()}
                    onRevealPasswords={revealPasswords}
                    onOpenBrowser={(acc) => void handleOpenBrowser(acc)}
                    onOpenBulkImport={() => setBulkImportOpen(true)}
                    demoCount={demoAccountCount}
                    onDeleteDemoAccounts={clearDemoRecords}
                    onBulkUpdateStatus={bulkUpdateAccountStatus}
                    onBulkDelete={bulkDeleteAccounts}
                    onViewDetails={setViewingAccount}
                    onEdit={setEditingAccount}
                    onDelete={setDeletingAccount}
                    onAdjustTokens={adjustAccountTokens}
                  />
                </div>
                <div>
                  <QuickFeaturesPanel
                    onExportCsv={handleExportCsv}
                    onFocusSearch={() => searchInputRef.current?.focus()}
                    onFilterPending={() => setStatusFilter('Pending')}
                    onOpenHistory={() => setActiveSection('history')}
                    onOpenSettings={() => setActiveSection('settings')}
                  />
                </div>
              </div>
            </>
          )}

          {activeSection === 'accounts' && (
            <>
              <StatCards stats={stats} loading={loading} />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveSection('account-creation')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg"
                >
                  <PlusCircle className="w-4 h-4" />
                  New Account Setup
                </button>
              </div>
              <AccountsTable
                accounts={accounts}
                loading={loading}
                rowsPerPage={settings.rowsPerPage}
                maskByDefault={settings.maskPasswordsByDefault}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                searchInputRef={searchInputRef}
                onRefresh={() => void refreshWorkspace()}
                onRevealPasswords={revealPasswords}
                onOpenBrowser={(acc) => void handleOpenBrowser(acc)}
                onOpenBulkImport={() => setBulkImportOpen(true)}
                demoCount={demoAccountCount}
                onDeleteDemoAccounts={clearDemoRecords}
                onBulkUpdateStatus={bulkUpdateAccountStatus}
                onBulkDelete={bulkDeleteAccounts}
                onViewDetails={setViewingAccount}
                onEdit={setEditingAccount}
                onDelete={setDeletingAccount}
                onAdjustTokens={adjustAccountTokens}
              />
            </>
          )}

          {activeSection === 'account-creation' && (
            <>
              <AccountCreationPanel
                defaultPlatform={settings.defaultPlatform}
                tokens={tokens}
                ads={ads}
                isAuthenticated={Boolean(user || adminSession)}
                onProvision={provisionAccounts}
                onOpenBrowserForAccount={(acc, ad) => void handleOpenBrowser(acc, ad)}
                onOpenAdManager={() => setActiveSection('advertisements')}
                onOpenBulkImport={() => setBulkImportOpen(true)}
                onLoadDefaultAccountProfile={
                  adminSession?.role === 'super_admin' ? loadDefaultAccountProfile : undefined
                }
                sharedStorage={adminSession?.role === 'super_admin'}
              />
              <AccountsTable
                accounts={accounts}
                loading={loading}
                rowsPerPage={settings.rowsPerPage}
                maskByDefault={settings.maskPasswordsByDefault}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                searchInputRef={searchInputRef}
                onRefresh={() => void refreshWorkspace()}
                onRevealPasswords={revealPasswords}
                onOpenBrowser={(acc) => void handleOpenBrowser(acc)}
                onOpenBulkImport={() => setBulkImportOpen(true)}
                demoCount={demoAccountCount}
                onDeleteDemoAccounts={clearDemoRecords}
                onBulkUpdateStatus={bulkUpdateAccountStatus}
                onBulkDelete={bulkDeleteAccounts}
                onViewDetails={setViewingAccount}
                onEdit={setEditingAccount}
                onDelete={setDeletingAccount}
                onAdjustTokens={adjustAccountTokens}
              />
            </>
          )}

          {activeSection === 'advertisements' && (
            <AdvertisementManagerPage
              ads={ads}
              accounts={accounts}
              postingHistory={postingHistory}
              onSaveAd={saveAdvertisement}
              onDeleteAd={deleteAdvertisement}
              onRecordManualPublish={recordManualPublish}
              onMarkAdPublished={markAdPublished}
              onOpenBrowserForAccount={(acc, queuedAd) => void handleOpenBrowser(acc, queuedAd)}
              onBulkUpdateAds={bulkUpdateAdStatus}
              onBulkDeleteAds={bulkDeleteAds}
            />
          )}

          {activeSection === 'history' && (
            <HistoryPage
              logs={logs}
              sessions={sessions}
              onInspectSession={(sess) => {
                setActiveSession(sess);
                setActiveBrowserAccount(accounts.find((a) => a.id === sess.accountId) ?? null);
                setBrowserLaunchError(null);
                setLaunchingBrowser(false);
                setBrowserModalOpen(true);
              }}
              onCloseSession={closeBrowserSession}
            />
          )}

          {activeSection === 'tokens' && (
            <TokenManagementPage
              tokens={tokens}
              onCreateToken={createTokenReference}
              onRevokeToken={revokeTokenReference}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsPage
              settings={settings}
              theme={theme}
              onThemeChange={setTheme}
              demoAccountCount={demoAccountCount}
              onDeleteDemoAccounts={clearDemoRecords}
              onSave={saveSettings}
            />
          )}

          {activeSection === 'reports' && (
            <ReportsPage
              accounts={accounts}
              ads={ads}
              tokens={tokens}
              postingHistory={postingHistory}
            />
          )}

          {activeSection === 'help' && <HelpPage />}
        </main>

        <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 transition-colors duration-200">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span className="font-semibold text-slate-700 dark:text-slate-200">MegaPersonals Automation</span>
            <span aria-hidden="true">·</span>
            <span>Authorized Account & Browser Manager</span>
          </div>
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            system developed by clinton weisei
          </span>
          <div className="flex items-center gap-1.5 tabular-nums">
            <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            <span>Workspace Synced: {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          </div>
        </footer>
      </div>

      {viewingAccount && (
        <ViewAccountModal
          account={viewingAccount}
          maskByDefault={settings.maskPasswordsByDefault}
          onRevealPasswords={revealPasswords}
          onOpenBrowser={(acc) => void handleOpenBrowser(acc)}
          onClose={() => setViewingAccount(null)}
        />
      )}

      {editingAccount && (
        <EditAccountModal
          account={editingAccount}
          onSave={(updates) => updateAccountRecord(editingAccount, updates)}
          onClose={() => setEditingAccount(null)}
        />
      )}

      {deletingAccount && (
        <DeleteAccountModal
          account={deletingAccount}
          onConfirm={() => deleteAccountRecord(deletingAccount)}
          onClose={() => setDeletingAccount(null)}
        />
      )}

      {loginModalOpen && (
        <LoginModal
          onSignInWithGoogle={async () => {
            setLoginModalOpen(false);
            await handleSignIn();
          }}
          onClose={() => setLoginModalOpen(false)}
        />
      )}

      {bulkImportOpen && (
        <BulkImportModal
          existingAccounts={accounts}
          defaultPlatform={settings.defaultPlatform}
          onImport={importAccountsBulk}
          onClose={() => setBulkImportOpen(false)}
          sharedStorage={adminSession?.role === 'super_admin'}
        />
      )}

      {browserModalOpen && (
        <BrowserSessionModal
          session={activeSession}
          account={activeBrowserAccount}
          ads={ads}
          initialAdId={queuedAdId}
          launching={launchingBrowser}
          launchError={browserLaunchError}
          onRefresh={handleRefreshSession}
          onInteract={handleInteractSession}
          onRecordManualPublish={recordManualPublish}
          onCloseSession={closeBrowserSession}
          onDismiss={() => setBrowserModalOpen(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
