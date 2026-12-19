import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Download,
  HelpCircle,
  Loader2,
  MapPin,
  Moon,
  Save,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  AdvertisementRecord,
  ApiTokenRecord,
  ApplicationSettingsRecord,
  ManagedAccount,
  PlatformType,
  PostingHistoryRecord,
} from '../types.ts';
import { computeReportsSummary, computeStateBreakdown } from '../utils/accountLogic.ts';

interface SettingsPageProps {
  settings: ApplicationSettingsRecord;
  theme?: 'light' | 'dark';
  onThemeChange?: (next: 'light' | 'dark') => void;
  demoAccountCount?: number;
  onDeleteDemoAccounts?: () => Promise<unknown>;
  onSave: (next: Omit<ApplicationSettingsRecord, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
}

export function SettingsPage({
  settings,
  theme = 'light',
  onThemeChange,
  demoAccountCount = 0,
  onDeleteDemoAccounts,
  onSave,
}: SettingsPageProps) {
  const [defaultPlatform, setDefaultPlatform] = useState<PlatformType>(settings.defaultPlatform);
  const [browserTimeoutSec, setBrowserTimeoutSec] = useState(settings.browserTimeoutSec);
  const [pauseOnVerification, setPauseOnVerification] = useState(settings.pauseOnVerification);
  const [strictSessionIsolation, setStrictSessionIsolation] = useState(
    settings.strictSessionIsolation,
  );
  const [maskPasswordsByDefault, setMaskPasswordsByDefault] = useState(
    settings.maskPasswordsByDefault,
  );
  const [rowsPerPage, setRowsPerPage] = useState(settings.rowsPerPage);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [clearingDemo, setClearingDemo] = useState(false);
  const [demoClearedMsg, setDemoClearedMsg] = useState<string | null>(null);

  useEffect(() => {
    setDefaultPlatform(settings.defaultPlatform);
    setBrowserTimeoutSec(settings.browserTimeoutSec);
    setPauseOnVerification(settings.pauseOnVerification);
    setStrictSessionIsolation(settings.strictSessionIsolation);
    setMaskPasswordsByDefault(settings.maskPasswordsByDefault);
    setRowsPerPage(settings.rowsPerPage);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedBanner(false);
    setErrorMsg(null);
    try {
      await onSave({
        defaultPlatform,
        browserTimeoutSec: Math.min(300, Math.max(10, Number(browserTimeoutSec) || 30)),
        pauseOnVerification,
        strictSessionIsolation,
        maskPasswordsByDefault,
        rowsPerPage: Math.min(100, Math.max(5, Number(rowsPerPage) || 10)),
      });
      setSavedBanner(true);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearDemo = async () => {
    if (!onDeleteDemoAccounts) return;
    setClearingDemo(true);
    setDemoClearedMsg(null);
    setErrorMsg(null);
    try {
      await onDeleteDemoAccounts();
      setConfirmClearDemo(false);
      setDemoClearedMsg('All DEMO accounts and sample data have been removed.');
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to remove demo accounts.');
    } finally {
      setClearingDemo(false);
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <Settings className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <div>
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">Application Settings</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Configure appearance, Playwright isolation defaults, credential masking, and table pagination.
            </p>
          </div>
        </div>

        {onThemeChange && (
          <div className="mt-5 pb-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Appearance Mode</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Choose Light or Dark theme. Your preference is saved automatically.
              </p>
            </div>
            <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => onThemeChange('light')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  theme === 'light'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light
              </button>
              <button
                type="button"
                onClick={() => onThemeChange('dark')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-slate-950 text-amber-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="set-platform" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Default Account Creation Platform
              </label>
              <select
                id="set-platform"
                value={defaultPlatform}
                onChange={(e) => setDefaultPlatform(e.target.value as PlatformType)}
                className="w-full px-3 py-2.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="MegaPersonals + Gmail">MegaPersonals + Gmail</option>
                <option value="MegaPersonals Only">MegaPersonals Only</option>
                <option value="Gmail Authorized Sync">Gmail Authorized Sync</option>
              </select>
            </div>

            <div>
              <label htmlFor="set-timeout" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Browser Navigation Timeout (seconds)
              </label>
              <input
                id="set-timeout"
                type="number"
                min={10}
                max={300}
                value={browserTimeoutSec}
                onChange={(e) => setBrowserTimeoutSec(Number(e.target.value))}
                className="w-full px-3 py-2.5 tabular-nums bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="set-rows" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Accounts Table Rows Per Page
              </label>
              <select
                id="set-rows"
                value={rowsPerPage}
                onChange={(e) => setRowsPerPage(Number(e.target.value))}
                className="w-full px-3 py-2.5 tabular-nums bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value={5}>5 rows</option>
                <option value={10}>10 rows</option>
                <option value={25}>25 rows</option>
                <option value={50}>50 rows</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={pauseOnVerification}
                onChange={(e) => setPauseOnVerification(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              <span className="text-slate-800 dark:text-slate-200">
                Pause browser workflows automatically when verification or login challenges appear
              </span>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={strictSessionIsolation}
                onChange={(e) => setStrictSessionIsolation(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              <span className="text-slate-800 dark:text-slate-200">
                Enforce isolated Playwright browser context per account (no shared cookies)
              </span>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={maskPasswordsByDefault}
                onChange={(e) => setMaskPasswordsByDefault(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              <span className="text-slate-800 dark:text-slate-200">
                Mask all passwords in tables until revealed through an authorized action
              </span>
            </label>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-3.5 py-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {savedBanner && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>Settings saved and applied.</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Settings
          </button>
        </form>
      </div>

      {onDeleteDemoAccounts && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                Workspace Data Cleanup
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {demoAccountCount > 0
                  ? `${demoAccountCount} DEMO account(s) currently in your workspace. Remove sample data once you add your real accounts.`
                  : 'No DEMO accounts currently in your workspace.'}
              </p>
            </div>
            {demoAccountCount > 0 && !confirmClearDemo && (
              <button
                type="button"
                onClick={() => setConfirmClearDemo(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete All Demo Accounts
              </button>
            )}
          </div>

          {confirmClearDemo && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-rose-900 dark:text-rose-100">
                Permanently remove all <strong>{demoAccountCount} DEMO account(s)</strong>, demo ads, and demo tokens? Real accounts remain untouched.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={clearingDemo}
                  onClick={() => void handleClearDemo()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-md cursor-pointer"
                >
                  {clearingDemo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearDemo(false)}
                  className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {demoClearedMsg && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>{demoClearedMsg}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface ReportsPageProps {
  accounts: ManagedAccount[];
  ads: AdvertisementRecord[];
  tokens: ApiTokenRecord[];
  postingHistory: PostingHistoryRecord[];
}

export function ReportsPage({
  accounts,
  ads,
  tokens,
  postingHistory,
}: ReportsPageProps) {
  const summary = computeReportsSummary(accounts, ads, tokens);
  const locationBreakdown = useMemo(() => computeStateBreakdown(ads), [ads]);

  const handleDownloadReport = () => {
    const lines: string[][] = [
      ['Section', 'Metric', 'Value', 'Detail'],
      ['Accounts', 'Total Accounts', String(summary.totalAccounts), `${summary.successfulAccounts} Active`],
      ['Accounts', 'Verification Rate', `${summary.verificationRate}%`, `${summary.verifiedAccounts} verified`],
      ['Ads', 'Total Ad Drafts', String(summary.totalAds), `${summary.readyDrafts} ready / ${summary.publishedAds} published`],
      ['History', 'Posting Events', String(postingHistory.length), 'Recorded workflow entries'],
      ['Tokens', 'Registered References', String(tokens.length), summary.hasUnlimited ? 'Unlimited quota active' : `${summary.usedQuota}/${summary.totalQuota}`],
      ...locationBreakdown.map((loc) => [
        'US Location',
        loc.location,
        String(loc.count),
        `${loc.published} published manually`,
      ]),
    ];
    const csv = lines
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'megapersonals-workspace-report.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const statusCounts = [
    {
      label: 'Active',
      count: accounts.filter((a) => a.accountStatus === 'Active').length,
      color: 'bg-emerald-600',
    },
    {
      label: 'Pending',
      count: accounts.filter((a) => a.accountStatus === 'Pending').length,
      color: 'bg-amber-500',
    },
    {
      label: 'Paused',
      count: accounts.filter((a) => a.accountStatus === 'Paused').length,
      color: 'bg-sky-600',
    },
    {
      label: 'Failed / Disabled',
      count: accounts.filter(
        (a) => a.accountStatus === 'Failed' || a.accountStatus === 'Disabled',
      ).length,
      color: 'bg-rose-600',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Live snapshot across your accounts, Women Seeking Men ad inventory, US cities, and API token quotas.
        </p>
        <button
          type="button"
          onClick={handleDownloadReport}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download CSV Report
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Verification Rate</p>
          <p className="text-2xl font-display font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {summary.verificationRate}%
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {summary.verifiedAccounts} of {summary.totalAccounts} verified
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Advertisement Inventory</p>
          <p className="text-2xl font-display font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {summary.totalAds}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {summary.readyDrafts} ready · {summary.publishedAds} published manually
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Manual Publish Events</p>
          <p className="text-2xl font-display font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {postingHistory.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Recorded in posting history</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">API Quota Utilization</p>
          <p className="text-2xl font-display font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {summary.hasUnlimited ? '∞ Unlimited' : `${summary.usedQuota} / ${summary.totalQuota}`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Across {tokens.length} registered token(s)</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
            <BarChart3 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display font-bold text-slate-900 dark:text-white">Account Status Breakdown</h3>
          </div>
          <div className="mt-5 space-y-4">
            {statusCounts.map((row) => {
              const pct =
                summary.totalAccounts > 0
                  ? Math.round((row.count / summary.totalAccounts) * 100)
                  : 0;
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{row.label}</span>
                    <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className={`h-full ${row.color}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
            <MapPin className="w-5 h-5 text-rose-500 dark:text-rose-400" />
            <h3 className="font-display font-bold text-slate-900 dark:text-white">Targeted US Locations</h3>
          </div>
          <div className="mt-5 space-y-3.5">
            {locationBreakdown.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No US-targeted ads yet. Create or import an account to auto-queue a Women Seeking Men draft.
              </p>
            ) : (
              locationBreakdown.slice(0, 8).map((loc) => {
                const pct =
                  summary.totalAds > 0 ? Math.round((loc.count / summary.totalAds) * 100) : 0;
                return (
                  <div key={loc.location} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {loc.location}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                        {loc.count} ad{loc.count === 1 ? '' : 's'} · {loc.published} live
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function HelpPage() {
  const sections = [
    {
      title: '1. Authorized Account Provisioning',
      body: 'Use the Account Creation Center to register existing authorized Gmail addresses and MegaPersonals account setups. Credentials are encrypted on the server using AES-256-GCM before storage in Cloud Firestore. New setups start with Pending Verification status until confirmed.',
    },
    {
      title: '2. Isolated Playwright Browser Sessions',
      body: 'Clicking OPEN BROWSER launches an isolated Chromium context on the backend with zero shared cookies or storage between accounts. If MegaPersonals presents a sign-in screen, CAPTCHA, phone check, or age verification prompt, automation pauses immediately and requests manual operator action.',
    },
    {
      title: '3. Advertisement Manager & Manual Publishing',
      body: 'Draft, edit, and organize listings by category, US state, and US city. Automatic posting is only permitted through an official authorized integration; otherwise, use Manual Publish to log your submission workflow and open the account browser.',
    },
    {
      title: '4. Token Management & Security',
      body: 'Register legitimate OAuth or API token references to track quotas and expiration dates. Never store raw private API keys in browser storage; configure CREDENTIAL_ENCRYPTION_KEY in server environment secrets for persistent cross-restart decryption.',
    },
  ];

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm max-w-4xl space-y-6">
      <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <HelpCircle className="w-6 h-6 text-blue-600 dark:text-blue-400" />
        <div>
          <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
            Operator Guide & Compliance Reference
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            How authorized setup, session isolation, and encrypted credential management work.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {sections.map((s) => (
          <div key={s.title} className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1.5">
            <h3 className="font-semibold text-slate-900 dark:text-white text-sm">{s.title}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{s.body}</p>
          </div>
        ))}
      </div>

      <div className="flex items-start gap-3 p-4 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-lg text-xs text-blue-900 dark:text-blue-200">
        <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Compliance Policy</p>
          <p className="mt-0.5">
            This application strictly prohibits mass Gmail generation, CAPTCHA solving, proxy-based verification evasion, or bypassing identity/age checks. All records labelled DEMO are non-production sample entries.
          </p>
        </div>
      </div>
    </div>
  );
}
