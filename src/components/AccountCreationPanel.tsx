import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Globe,
  Infinity as InfinityIcon,
  KeyRound,
  Loader2,
  MapPin,
  Megaphone,
  Play,
  Rocket,
  Settings2,
  Upload,
} from 'lucide-react';
import type {
  AdvertisementRecord,
  ApiTokenRecord,
  DefaultAccountProfile,
  ManagedAccount,
  PlatformType,
} from '../types.ts';
import { MAX_PROVISION_QUANTITY, validateProvisionInput } from '../utils/accountLogic.ts';
import { AD_CATEGORIES, US_STATES_CATALOG } from '../utils/locations.ts';

interface AccountCreationPanelProps {
  defaultPlatform: PlatformType;
  tokens: ApiTokenRecord[];
  ads?: AdvertisementRecord[];
  isAuthenticated: boolean;
  onProvision: (input: {
    platform: PlatformType;
    quantity: number;
    username?: string;
    gmailAddress?: string;
    gmailPassword?: string;
    megaEmail?: string;
    megaPassword?: string;
    associatedIp?: string;
    authorizedTokenRef?: string;
    oneClick?: boolean;
    markVerified?: boolean;
    autoQueueAd?: boolean;
    adCategory?: string;
    adState?: string;
    adCity?: string;
  }) => Promise<ManagedAccount[]>;
  onOpenAutoLoginBrowser?: () => void;
  onOpenBrowserForAccount?: (account: ManagedAccount, queuedAd?: AdvertisementRecord) => void;
  onOpenAdManager?: () => void;
  onOpenBulkImport?: () => void;
  onLoadDefaultAccountProfile?: () => Promise<DefaultAccountProfile>;
  hasAccounts?: boolean;
  compact?: boolean;
  sharedStorage?: boolean;
}

const PROGRESS_STEPS = [
  'Validating authorized setup request',
  'Encrypting workspace credentials (AES-256-GCM)',
  'Generating unlimited workspace token',
  'Saving records to dashboard',
];

function BotIllustration() {
  return (
    <svg
      viewBox="0 0 120 110"
      className="w-24 h-24 shrink-0 hidden sm:block"
      aria-hidden="true"
    >
      <circle cx="60" cy="56" r="46" fill="#DBEAFE" />
      <rect x="44" y="12" width="32" height="6" rx="3" fill="#2563EB" />
      <circle cx="60" cy="10" r="4" fill="#38BDF8" />
      <rect x="33" y="22" width="54" height="38" rx="14" fill="#FFFFFF" stroke="#2563EB" strokeWidth="3" />
      <rect x="41" y="30" width="38" height="22" rx="8" fill="#0F172A" />
      <circle cx="51" cy="41" r="3.5" fill="#38BDF8" />
      <circle cx="69" cy="41" r="3.5" fill="#38BDF8" />
      <path d="M53 47 Q60 51 67 47" stroke="#38BDF8" strokeWidth="2" fill="none" strokeLinecap="round" />
      <rect x="28" y="64" width="64" height="26" rx="8" fill="#FFFFFF" stroke="#2563EB" strokeWidth="3" />
      <rect x="38" y="70" width="44" height="26" rx="4" fill="#64748B" />
      <rect x="41" y="73" width="38" height="18" rx="2" fill="#E2E8F0" />
      <circle cx="60" cy="82" r="3" fill="#2563EB" />
    </svg>
  );
}

export function AccountCreationPanel({
  defaultPlatform,
  tokens,
  ads = [],
  isAuthenticated,
  onProvision,
  onOpenAutoLoginBrowser,
  onOpenBrowserForAccount,
  onOpenAdManager,
  onOpenBulkImport,
  onLoadDefaultAccountProfile,
  hasAccounts = false,
  compact = false,
  sharedStorage = false,
}: AccountCreationPanelProps) {
  const [platform, setPlatform] = useState<PlatformType>(defaultPlatform);
  const [quantity, setQuantity] = useState<number>(1);
  const [showCustomConfig, setShowCustomConfig] = useState(!compact);

  const [username, setUsername] = useState('');
  const [gmailAddress, setGmailAddress] = useState('');
  const [gmailPassword, setGmailPassword] = useState('');
  const [megaEmail, setMegaEmail] = useState('');
  const [megaPassword, setMegaPassword] = useState('');
  const [associatedIp, setAssociatedIp] = useState('198.51.100.10');
  const [authorizedTokenRef, setAuthorizedTokenRef] = useState('');
  const [markVerified, setMarkVerified] = useState(true);
  const [autoQueueAd, setAutoQueueAd] = useState(true);
  const [adCategory, setAdCategory] = useState<string>(AD_CATEGORIES[0]);
  const [adState, setAdState] = useState<string>('');
  const [adCity, setAdCity] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastCreatedProfile, setLastCreatedProfile] = useState<{
    account: ManagedAccount;
    queuedAdCount: number;
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  useEffect(() => {
    setPlatform(defaultPlatform);
  }, [defaultPlatform]);

  const adCityOptions = useMemo(() => {
    if (!adState) return [];
    return US_STATES_CATALOG.find((s) => s.stateName === adState)?.cities ?? [];
  }, [adState]);

  const activeTokens = tokens.filter((t) => t.status === 'Active');
  const hasManualInputs = Boolean(
    username.trim() ||
      gmailAddress.trim() ||
      gmailPassword ||
      megaEmail.trim() ||
      megaPassword,
  );

  const runProvisioning = async (
    oneClick: boolean,
    defaultProfile?: DefaultAccountProfile,
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!oneClick) {
      const resolvedGmail =
        gmailAddress.trim() || megaEmail.trim() || defaultProfile?.email || '';
      const resolvedMega =
        megaEmail.trim() || gmailAddress.trim() || defaultProfile?.email || '';
      const resolvedGmailPw =
        gmailPassword || megaPassword || defaultProfile?.password || '';
      const resolvedMegaPw =
        megaPassword || gmailPassword || defaultProfile?.password || '';
      const validationError = validateProvisionInput({
        platform,
        quantity,
        gmailAddress: resolvedGmail,
        gmailPassword: resolvedGmailPw,
        megaEmail: resolvedMega,
        megaPassword: resolvedMegaPw,
        associatedIp,
      });
      if (validationError) {
        setErrorMsg(validationError);
        return;
      }
    }

    setSubmitting(true);
    setProgressStep(1);
    try {
      await new Promise((r) => setTimeout(r, 120));
      setProgressStep(2);
      await new Promise((r) => setTimeout(r, 120));
      setProgressStep(3);

      const resolvedGmailAddress =
        gmailAddress.trim() || megaEmail.trim() || defaultProfile?.email || undefined;
      const resolvedMegaEmail =
        megaEmail.trim() || gmailAddress.trim() || defaultProfile?.email || undefined;
      const resolvedGmailPassword =
        gmailPassword || megaPassword || defaultProfile?.password || undefined;
      const resolvedMegaPassword =
        megaPassword || gmailPassword || defaultProfile?.password || undefined;
      const resolvedAdState = adState || undefined;
      const resolvedAdCity = adState && adCity ? adCity : undefined;
      const shouldAutoQueueAd =
        (sharedStorage || autoQueueAd) && platform !== 'Gmail Authorized Sync';
      const created = await onProvision({
        platform,
        quantity,
        username: username.trim() || defaultProfile?.username || undefined,
        gmailAddress: resolvedGmailAddress,
        gmailPassword: resolvedGmailPassword,
        megaEmail: resolvedMegaEmail,
        megaPassword: resolvedMegaPassword,
        associatedIp: associatedIp.trim() || undefined,
        authorizedTokenRef: authorizedTokenRef || undefined,
        oneClick,
        markVerified: oneClick ? false : markVerified,
        autoQueueAd: shouldAutoQueueAd,
        adCategory: shouldAutoQueueAd ? adCategory : undefined,
        adState: shouldAutoQueueAd ? resolvedAdState : undefined,
        adCity: shouldAutoQueueAd ? resolvedAdCity : undefined,
      });

      setProgressStep(4);
      if (created[0]) {
        setLastCreatedProfile({
          account: created[0],
          queuedAdCount: shouldAutoQueueAd ? created.length : 0,
        });
      }
      setSuccessMsg(
        shouldAutoQueueAd
          ? `${created.length} account(s) added (${created[0]?.megaEmail}) with unlimited token ${created[0]?.generatedToken} and ${created.length} queued ${adCategory} ad draft(s).`
          : `${created.length} account(s) added (${created[0]?.megaEmail}) with unlimited token ${created[0]?.generatedToken}.`,
      );
      if (!oneClick) {
        setUsername('');
        setGmailAddress('');
        setGmailPassword('');
        setMegaEmail('');
        setMegaPassword('');
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Account setup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasManualInputs && quantity === 1 && onLoadDefaultAccountProfile) {
      setErrorMsg(null);
      setSuccessMsg(null);
      setSubmitting(true);
      void (async () => {
        try {
          const defaultProfile = await onLoadDefaultAccountProfile();
          await runProvisioning(false, defaultProfile);
        } catch (error) {
          setErrorMsg(
            error instanceof Error
              ? error.message
              : 'Could not load default account credentials.',
          );
        } finally {
          setSubmitting(false);
        }
      })();
      return;
    }
    void runProvisioning(!hasManualInputs);
  };

  const handleCopyToken = async (tokenText: string) => {
    try {
      await navigator.clipboard.writeText(tokenText);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section
      aria-label="Account Creation Center"
      className={compact ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch' : 'space-y-4'}
    >
      <div
        className={`${
          compact ? 'xl:col-span-8' : ''
        } bg-gradient-to-r from-[#EBF4FF] via-[#F4F8FF] to-white dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/90 border border-blue-200/80 dark:border-slate-700 rounded-xl p-5 shadow-xs flex flex-col justify-between transition-colors duration-200`}
      >
        <div className="flex flex-col md:flex-row md:items-center gap-5">
          <BotIllustration />

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Rocket className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <h2 className="text-xl font-display font-bold text-rose-800 dark:text-rose-300">
                  Account Creation Center
                </h2>
              </div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {isAuthenticated ? 'Cloud Firestore · Encrypted' : 'Local Workspace'}
              </span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              Connect existing authorized Gmail &amp; MegaPersonals accounts — added directly to your dashboard with unlimited tokens
            </p>
            <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
              Automated Gmail registration is not supported; supply existing authorized accounts to sync and manage status.
            </p>

            <form onSubmit={handleFormSubmit} className="mt-4">
              <div className="flex flex-wrap items-stretch gap-2.5">
                <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 flex-1 min-w-[205px]">
                  <label
                    htmlFor="creation-platform"
                    className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5"
                  >
                    Select Platform
                  </label>
                  <select
                    id="creation-platform"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as PlatformType)}
                    className="w-full text-[13px] font-medium text-slate-900 dark:text-slate-100 bg-transparent dark:bg-slate-800 focus:outline-none"
                  >
                    <option value="MegaPersonals + Gmail">MegaPersonals + Gmail</option>
                    <option value="Gmail Authorized Sync">Gmail Authorized Sync</option>
                    <option value="MegaPersonals Only">MegaPersonals Only</option>
                  </select>
                </div>

                <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 w-32">
                  <label
                    htmlFor="creation-quantity"
                    className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5"
                  >
                    Quantity
                  </label>
                  <select
                    id="creation-quantity"
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    className="w-full text-[13px] font-medium text-slate-900 dark:text-slate-100 bg-transparent dark:bg-slate-800 focus:outline-none tabular-nums"
                  >
                    {Array.from({ length: MAX_PROVISION_QUANTITY }, (_, index) => index + 1).map((qty) => (
                      <option key={qty} value={qty}>
                        {qty} {qty === 1 ? 'Account' : 'Accounts'}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-all whitespace-nowrap shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {hasManualInputs ? 'Saving...' : 'Creating...'}
                    </>
                  ) : (
                    <>
                      {hasManualInputs ? (
                        <>
                          <Check className="w-4 h-4" />
                          Save Account
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current" />
                          Start Account Creation
                        </>
                      )}
                    </>
                  )}
                </button>
              </div>

              {sharedStorage ? (
                <p className="mt-3 rounded-lg border border-blue-200/70 bg-white/75 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                  {platform === 'Gmail Authorized Sync'
                    ? 'Gmail-only account setups do not create MegaPersonals ad drafts.'
                    : 'Each new MegaPersonals account gets a Ready ad draft in the shared workspace for manual review and posting.'}
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 bg-white/75 dark:bg-slate-800/70 border border-blue-200/70 dark:border-slate-700 rounded-lg px-3 py-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoQueueAd}
                    onChange={(e) => setAutoQueueAd(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600"
                  />
                  <Megaphone className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>Auto-queue {adCategory} ad draft</span>
                </label>

                {autoQueueAd && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="Default ad category"
                      value={adCategory}
                      onChange={(e) => setAdCategory(e.target.value)}
                      className="px-2 py-1 text-[11px] bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                    >
                      {AD_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Target US state for auto-queued ad"
                      value={adState}
                      onChange={(e) => {
                        const nextState = e.target.value;
                        setAdState(nextState);
                        const preset = US_STATES_CATALOG.find((s) => s.stateName === nextState)?.cities ?? [];
                        setAdCity(preset[0] ?? '');
                      }}
                      className="px-2 py-1 text-[11px] bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                    >
                      <option value="">Auto-rotate US cities</option>
                      {US_STATES_CATALOG.map((st) => (
                        <option key={st.stateCode} value={st.stateName}>
                          {st.stateName} ({st.stateCode})
                        </option>
                      ))}
                    </select>
                    {adState && adCityOptions.length > 0 && (
                      <select
                        aria-label="Target US city for auto-queued ad"
                        value={adCity}
                        onChange={(e) => setAdCity(e.target.value)}
                        className="px-2 py-1 text-[11px] bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        {adCityOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    )}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowCustomConfig((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-300 cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    {showCustomConfig
                      ? 'Hide account input fields'
                      : 'Enter existing MegaPersonals / Gmail account credentials'}
                    {showCustomConfig ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {onOpenBulkImport && (
                    <button
                      type="button"
                      onClick={onOpenBulkImport}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:text-rose-900 dark:hover:text-rose-300 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Bulk Import CSV / Paste
                    </button>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <InfinityIcon className="w-3.5 h-3.5" />
                  Unlimited token auto-generated per account
                </span>
              </div>

              {showCustomConfig && (
                <div className="mt-3 pt-3 border-t border-blue-200/60 dark:border-slate-700 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="creation-username"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Account Username
                      </label>
                      <input
                        id="creation-username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="e.g. miami_host01"
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="creation-gmail"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Authorized Gmail Address
                      </label>
                      <input
                        id="creation-gmail"
                        type="email"
                        value={gmailAddress}
                        onChange={(e) => setGmailAddress(e.target.value)}
                        placeholder="operator.account@gmail.com"
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="creation-gmail-pw"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Gmail Password / App Credential
                      </label>
                      <input
                        id="creation-gmail-pw"
                        type="password"
                        value={gmailPassword}
                        onChange={(e) => setGmailPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="creation-mega-email"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        MegaPersonals Login Email
                      </label>
                      <input
                        id="creation-mega-email"
                        type="email"
                        value={megaEmail}
                        onChange={(e) => setMegaEmail(e.target.value)}
                        placeholder="account@example.com"
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="creation-mega-pw"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        MegaPersonals Password
                      </label>
                      <input
                        id="creation-mega-pw"
                        type="password"
                        value={megaPassword}
                        onChange={(e) => setMegaPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="creation-ip"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        IP / Proxy Address
                      </label>
                      <input
                        id="creation-ip"
                        type="text"
                        value={associatedIp}
                        onChange={(e) => setAssociatedIp(e.target.value)}
                        placeholder="198.51.100.10 or http://host:port"
                        className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={markVerified}
                        onChange={(e) => setMarkVerified(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600"
                      />
                      <span>Existing verified MegaPersonals account (mark Active & Verified immediately)</span>
                    </label>

                    <div className="flex items-center gap-2">
                      <label htmlFor="creation-token" className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Token Override:
                      </label>
                      <select
                        id="creation-token"
                        value={authorizedTokenRef}
                        onChange={(e) => setAuthorizedTokenRef(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                      >
                        <option value="">Auto-Generate Unlimited Token</option>
                        {activeTokens.map((tok) => (
                          <option key={tok.id} value={tok.tokenReference}>
                            {tok.tokenReference}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>

        {(submitting || progressStep > 0) && (
          <div className="mt-3 bg-white/90 dark:bg-slate-800 border border-blue-100 dark:border-slate-700 rounded-lg p-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
              <span>{PROGRESS_STEPS[Math.max(0, progressStep - 1)]}</span>
              <span className="tabular-nums font-mono">{Math.min(100, progressStep * 25)}%</span>
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{ width: `${Math.min(100, progressStep * 25)}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-3.5 py-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="mt-3 space-y-2 text-xs text-emerald-900 dark:text-emerald-100 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3.5 py-2.5"
          >
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
              <span>{successMsg}</span>
            </div>

            {lastCreatedProfile && (() => {
              const linkedAd = ads.find((a) => a.accountId === lastCreatedProfile.account.id);
              return (
                <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80 rounded-lg p-3 space-y-2.5 text-[11px]">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Profile Username</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{lastCreatedProfile.account.username}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Portal Email</span>
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate block">
                        {lastCreatedProfile.account.megaEmail}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Status</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {lastCreatedProfile.account.accountStatus} · {lastCreatedProfile.account.verificationStatus}
                      </span>
                    </div>
                  </div>
                  {(linkedAd || lastCreatedProfile.queuedAdCount > 0) && (
                    <div className="px-2.5 py-2 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/70 rounded-md flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 text-indigo-900 dark:text-indigo-200">
                        <Megaphone className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate font-medium">
                          {linkedAd
                            ? `Queued Ad: ${linkedAd.title}`
                            : `${lastCreatedProfile.queuedAdCount} Women Seeking Men ad draft(s) queued`}
                        </span>
                        {linkedAd && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                            <MapPin className="w-3 h-3" />
                            {linkedAd.usCity}, {linkedAd.usState}
                          </span>
                        )}
                      </div>
                      {onOpenAdManager && (
                        <button
                          type="button"
                          onClick={onOpenAdManager}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-semibold rounded shrink-0 whitespace-nowrap"
                        >
                          <Megaphone className="w-3 h-3" />
                          Open Ad Manager
                        </button>
                      )}
                    </div>
                  )}
                  <div className="pt-2 border-t border-emerald-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">Profile Token (Unlimited):</span>
                      <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                        {lastCreatedProfile.account.generatedToken}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyToken(lastCreatedProfile.account.generatedToken)}
                        className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 rounded border border-emerald-200 dark:border-emerald-800 shrink-0"
                        title="Copy unlimited token"
                      >
                        {copiedToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedToken ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    {onOpenBrowserForAccount && (
                      <button
                        type="button"
                        onClick={() => onOpenBrowserForAccount(lastCreatedProfile.account, linkedAd)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold rounded-md shrink-0 whitespace-nowrap"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        {linkedAd ? 'Open Browser & Fill Ad' : 'Open Browser'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {compact && onOpenAutoLoginBrowser && (
        <div className="xl:col-span-4 relative overflow-hidden bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4 transition-colors duration-200">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  Auto Login Browser
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Open your verified MegaPersonals account directly &amp; post ads
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 rounded-lg px-3 py-2.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Queued Ads</span>
                <span className="text-base font-display font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
                  {ads.filter((a) => a.publishingStatus !== 'Published Manually' && a.publishingStatus !== 'Archived').length}
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 rounded-lg px-3 py-2.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Live / Published</span>
                <span className="text-base font-display font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {ads.filter((a) => a.publishingStatus === 'Published Manually').length}
                </span>
              </div>
            </div>
            {onOpenAdManager && ads.length > 0 && (
              <button
                type="button"
                onClick={onOpenAdManager}
                className="w-full inline-flex items-center justify-between px-3 py-2 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/70 rounded-lg text-xs font-medium text-indigo-800 dark:text-indigo-200 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Megaphone className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  Manage US Ad Queue ({ads.length})
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!hasAccounts}
            onClick={onOpenAutoLoginBrowser}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-b from-orange-400 to-orange-500 hover:from-orange-500 hover:to-orange-600 disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-sm transition-all whitespace-nowrap cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            Open & Login Now
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </section>
  );
}
