import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CopyPlus,
  Edit3,
  Globe,
  Loader2,
  MapPin,
  Megaphone,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  AdvertisementRecord,
  ManagedAccount,
  PostingHistoryRecord,
} from '../types.ts';
import { AD_CATEGORIES, US_STATES_CATALOG } from '../utils/locations.ts';
import { filterAdvertisements, validateAdvertisementInput } from '../utils/accountLogic.ts';

interface AdvertisementManagerPageProps {
  ads: AdvertisementRecord[];
  accounts: ManagedAccount[];
  postingHistory: PostingHistoryRecord[];
  onSaveAd: (
    ad: Omit<AdvertisementRecord, 'id' | 'ownerId' | 'createdAtMs' | 'updatedAtMs'> & {
      id?: string;
    },
  ) => Promise<void>;
  onDeleteAd: (ad: AdvertisementRecord) => Promise<void>;
  onRecordManualPublish: (
    ad: AdvertisementRecord,
    accountEmail: string,
    notes: string,
  ) => Promise<void>;
  onMarkAdPublished?: (
    ad: AdvertisementRecord,
    accountEmail: string,
    notes?: string,
  ) => Promise<void>;
  onOpenBrowserForAccount: (account: ManagedAccount, queuedAd?: AdvertisementRecord) => void;
  onBulkUpdateAds?: (
    selected: AdvertisementRecord[],
    updates: {
      draftStatus?: AdvertisementRecord['draftStatus'];
      publishingStatus?: AdvertisementRecord['publishingStatus'];
    },
  ) => Promise<void>;
  onBulkDeleteAds?: (selected: AdvertisementRecord[]) => Promise<void>;
}

const DEFAULT_STATE = US_STATES_CATALOG.find((s) => s.stateCode === 'FL') ?? US_STATES_CATALOG[0];

export function AdvertisementManagerPage({
  ads,
  accounts,
  postingHistory,
  onSaveAd,
  onDeleteAd,
  onRecordManualPublish,
  onMarkAdPublished,
  onOpenBrowserForAccount,
  onBulkUpdateAds,
  onBulkDeleteAds,
}: AdvertisementManagerPageProps) {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(AD_CATEGORIES[0]);
  const [usState, setUsState] = useState(DEFAULT_STATE.stateName);
  const [usCity, setUsCity] = useState(DEFAULT_STATE.cities[0]);
  const [customCity, setCustomCity] = useState('');
  const [useCustomCity, setUseCustomCity] = useState(false);
  const [draftStatus, setDraftStatus] = useState<'Draft' | 'Ready'>('Ready');
  const [publishingStatus, setPublishingStatus] = useState<
    AdvertisementRecord['publishingStatus']
  >('Not Published');

  const [filterSearch, setFilterSearch] = useState('');
  const [filterState, setFilterState] = useState('All');
  const [filterCity, setFilterCity] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [selectedAdIds, setSelectedAdIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const stateSelectRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    const valid = new Set(ads.map((a) => a.id));
    setSelectedAdIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [ads]);

  useEffect(() => {
    if (accounts.length === 0) return;
    setAccountId((prev) => (prev && accounts.some((a) => a.id === prev) ? prev : accounts[0].id));
  }, [accounts]);

  const citiesForState = useMemo(() => {
    return (
      US_STATES_CATALOG.find((s) => s.stateName === usState)?.cities ??
      US_STATES_CATALOG[0].cities
    );
  }, [usState]);

  const filterCityOptions = useMemo(() => {
    const relevant = filterState === 'All' ? ads : ads.filter((a) => a.usState === filterState);
    const set = new Set<string>(relevant.map((a) => a.usCity).filter(Boolean));
    if (filterState !== 'All') {
      const preset = US_STATES_CATALOG.find((s) => s.stateName === filterState)?.cities ?? [];
      preset.forEach((c) => set.add(c));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [ads, filterState]);

  const filteredAds = useMemo(
    () =>
      filterAdvertisements(ads, {
        stateFilter: filterState,
        cityFilter: filterCity,
        categoryFilter: filterCategory,
        searchQuery: filterSearch,
      }),
    [ads, filterState, filterCity, filterCategory, filterSearch],
  );

  const handleStateChange = (nextState: string) => {
    setUsState(nextState);
    const nextCities =
      US_STATES_CATALOG.find((s) => s.stateName === nextState)?.cities ?? [];
    if (nextCities.length > 0) {
      setUsCity(nextCities[0]);
    }
    setUseCustomCity(false);
    setCustomCity('');
  };

  const resetForm = () => {
    setEditingId(undefined);
    setAccountId(accounts[0]?.id ?? '');
    setTitle('');
    setDescription('');
    setCategory(AD_CATEGORIES[0]);
    setUsState(DEFAULT_STATE.stateName);
    setUsCity(DEFAULT_STATE.cities[0]);
    setCustomCity('');
    setUseCustomCity(false);
    setDraftStatus('Ready');
    setPublishingStatus('Not Published');
  };

  const handleEdit = (ad: AdvertisementRecord) => {
    setEditingId(ad.id);
    setAccountId(ad.accountId);
    setTitle(ad.title);
    setDescription(ad.description);
    setCategory(ad.category);
    setUsState(ad.usState);
    const knownCities =
      US_STATES_CATALOG.find((s) => s.stateName === ad.usState)?.cities ?? [];
    if (knownCities.includes(ad.usCity)) {
      setUseCustomCity(false);
      setUsCity(ad.usCity);
      setCustomCity('');
    } else {
      setUseCustomCity(true);
      setCustomCity(ad.usCity);
    }
    setDraftStatus(ad.draftStatus);
    setPublishingStatus(ad.publishingStatus);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleDuplicateToNewCity = (ad: AdvertisementRecord) => {
    setEditingId(undefined);
    setAccountId(ad.accountId);
    setTitle(ad.title);
    setDescription(ad.description);
    setCategory(ad.category);
    setUsState(ad.usState);
    setUseCustomCity(false);
    setCustomCity('');
    const nextCities =
      US_STATES_CATALOG.find((s) => s.stateName === ad.usState)?.cities ?? [];
    const altCity = nextCities.find((c) => c !== ad.usCity) ?? nextCities[0] ?? ad.usCity;
    setUsCity(altCity);
    setDraftStatus('Ready');
    setPublishingStatus('Not Published');
    setErrorMsg(null);
    setSuccessMsg(
      `Duplicated "${ad.title}" — pick a new US State & City below, then click Save Ad Draft.`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => stateSelectRef.current?.focus(), 200);
  };

  const toggleSelectAd = (id: string) => {
    setSelectedAdIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredIds = filteredAds.map((a) => a.id);
  const allFilteredSelected =
    filteredIds.length > 0 && filteredIds.every((id) => selectedAdIds.has(id));
  const selectedAds = useMemo(
    () => ads.filter((a) => selectedAdIds.has(a.id)),
    [ads, selectedAdIds],
  );

  const toggleSelectAllFiltered = () => {
    setSelectedAdIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) filteredIds.forEach((id) => next.delete(id));
      else filteredIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const runBulkAds = async (fn: () => Promise<void>) => {
    setBulkBusy(true);
    setErrorMsg(null);
    try {
      await fn();
      setSelectedAdIds(new Set());
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Bulk advertisement action failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const resolvedCity = useCustomCity ? customCity.trim() : usCity;
    const validationError = validateAdvertisementInput({
      title,
      description,
      category,
      usState,
      usCity: resolvedCity,
    });
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSaving(true);
    try {
      await onSaveAd({
        id: editingId,
        accountId: accountId || accounts[0]?.id || '',
        title: title.trim(),
        description: description.trim(),
        category,
        usState,
        usCity: resolvedCity,
        draftStatus,
        publishingStatus,
        isDemo: false,
      });
      setSuccessMsg(
        editingId
          ? `Advertisement updated for ${resolvedCity}, ${usState} (${category}).`
          : `Advertisement saved for ${resolvedCity}, ${usState} (${category}).`,
      );
      resetForm();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to save advertisement.');
    } finally {
      setSaving(false);
    }
  };

  const handleManualPublish = async (ad: AdvertisementRecord, openBrowser = false) => {
    const linkedAccount = accounts.find((a) => a.id === ad.accountId) ?? accounts[0];
    if (!linkedAccount) {
      setErrorMsg('Create or select an account before starting a manual publish workflow.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onRecordManualPublish(
        ad,
        linkedAccount.megaEmail,
        `Prepared in Advertisement Manager (${ad.category} · ${ad.usCity}, ${ad.usState}). Complete manual review & submission in isolated Playwright browser.`,
      );
      setSuccessMsg(
        `Manual publishing workflow logged for "${ad.title}" (${ad.usCity}, ${ad.usState}). Launch Open Browser to review and submit in the portal.`,
      );
      if (openBrowser) {
        onOpenBrowserForAccount(linkedAccount, ad);
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to start manual publish workflow.');
    }
  };

  const handleMarkPublished = async (ad: AdvertisementRecord) => {
    if (!onMarkAdPublished) return;
    const linkedAccount = accounts.find((a) => a.id === ad.accountId) ?? accounts[0];
    const email = linkedAccount?.megaEmail ?? 'unassigned@account';
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onMarkAdPublished(ad, email);
      setSuccessMsg(`Marked "${ad.title}" as Published Manually and recorded in Posting History.`);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to mark advertisement as published.');
    }
  };

  const handleDeleteClick = async (ad: AdvertisementRecord) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onDeleteAd(ad);
      setSuccessMsg(`Deleted advertisement "${ad.title}".`);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to delete advertisement.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl px-4 py-3 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
        <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <span className="font-semibold">Policy &amp; Workflow Notice:</span> Automated Gmail registration and unattended third-party auto-posting are not enabled. Use existing authorized accounts and review US city/state targeting below before submitting manually inside the isolated browser session (all verification checks remain manual).
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              {editingId ? 'Edit Advertisement' : 'Create Advertisement Draft'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Target Women Seeking Men and other categories across all 50 US states &amp; DC with city-level organization.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg self-start transition-colors"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <label htmlFor="ad-title" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Advertisement Title
              </label>
              <input
                id="ad-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Enter clear, compliant listing headline..."
                className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label htmlFor="ad-account" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Target Account
              </label>
              <select
                id="ad-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {accounts.length === 0 && <option value="">No accounts yet</option>}
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    #{acc.accountNumber} · {acc.megaEmail} ({acc.accountStatus})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ad-category" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <select
                id="ad-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {AD_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ad-state" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                US State (50 States + DC)
              </label>
              <select
                ref={stateSelectRef}
                id="ad-state"
                value={usState}
                onChange={(e) => handleStateChange(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {US_STATES_CATALOG.map((st) => (
                  <option key={st.stateCode} value={st.stateName}>
                    {st.stateName} ({st.stateCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="ad-city" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  US City
                </label>
                <button
                  type="button"
                  onClick={() => setUseCustomCity((v) => !v)}
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300"
                >
                  {useCustomCity ? 'Choose preset city' : 'Enter custom city'}
                </button>
              </div>
              {useCustomCity ? (
                <input
                  id="ad-city"
                  type="text"
                  value={customCity}
                  onChange={(e) => setCustomCity(e.target.value)}
                  placeholder={`Enter city in ${usState}...`}
                  className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              ) : (
                <select
                  id="ad-city"
                  value={usCity}
                  onChange={(e) => setUsCity(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {citiesForState.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="ad-desc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              id="ad-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write advertisement body copy..."
              className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label htmlFor="ad-draft-status" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Draft Status
              </label>
              <select
                id="ad-draft-status"
                value={draftStatus}
                onChange={(e) => setDraftStatus(e.target.value as 'Draft' | 'Ready')}
                className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="Draft">Draft</option>
                <option value="Ready">Ready</option>
              </select>
            </div>

            <div>
              <label htmlFor="ad-pub-status" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Publishing Status
              </label>
              <select
                id="ad-pub-status"
                value={publishingStatus}
                onChange={(e) =>
                  setPublishingStatus(e.target.value as AdvertisementRecord['publishingStatus'])
                }
                className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="Not Published">Not Published</option>
                <option value="Manual Workflow Pending">Manual Workflow Pending</option>
                <option value="Published Manually">Published Manually</option>
                <option value="Archived">Archived</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {editingId ? 'Save Advertisement' : 'Save Ad Draft'}
            </button>
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 text-sm text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg px-4 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-lg px-4 py-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}
        </form>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                Saved Advertisements ({filteredAds.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Filter campaigns by US state, city, or category, then launch Open Browser to review and post manually.
              </p>
            </div>
            <Megaphone className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search advertisements"
                value={filterSearch}
                onChange={(e) => setFilterSearch(e.target.value)}
                placeholder="Search title, city, state..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <select
              aria-label="Filter by category"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="All">All Categories</option>
              {AD_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by US state"
              value={filterState}
              onChange={(e) => {
                setFilterState(e.target.value);
                setFilterCity('All');
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="All">All US States</option>
              {US_STATES_CATALOG.map((st) => (
                <option key={st.stateCode} value={st.stateName}>
                  {st.stateName} ({st.stateCode})
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by US city"
              value={filterCity}
              onChange={(e) => setFilterCity(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="All">All Cities</option>
              {filterCityOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          {selectedAds.length > 0 && (
            <div className="px-3 py-2 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-blue-900 dark:text-blue-200">
                {selectedAds.length} ad{selectedAds.length === 1 ? '' : 's'} selected
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {onBulkUpdateAds && (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        void runBulkAds(() =>
                          onBulkUpdateAds(selectedAds, { draftStatus: 'Ready' }),
                        )
                      }
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded"
                    >
                      Mark Ready
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        void runBulkAds(() =>
                          onBulkUpdateAds(selectedAds, { draftStatus: 'Draft' }),
                        )
                      }
                      className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 font-medium rounded"
                    >
                      Mark Draft
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        void runBulkAds(() =>
                          onBulkUpdateAds(selectedAds, { publishingStatus: 'Archived' }),
                        )
                      }
                      className="px-2.5 py-1 bg-slate-600 hover:bg-slate-700 text-white font-semibold rounded"
                    >
                      Archive
                    </button>
                  </>
                )}
                {onBulkDeleteAds && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkAds(() => onBulkDeleteAds(selectedAds))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete Selected
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedAdIds(new Set())}
                  className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {filteredAds.length > 0 && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              <span>Select all visible advertisements ({filteredAds.length})</span>
            </label>
          )}
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredAds.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {ads.length === 0
                ? 'No advertisements prepared yet. Create your first draft above.'
                : 'No advertisements match your current US location or category filters.'}
            </div>
          ) : (
            filteredAds.map((ad) => {
              const linked = accounts.find((a) => a.id === ad.accountId);
              const isSelected = selectedAdIds.has(ad.id);
              return (
                <div
                  key={ad.id}
                  className={`p-5 flex flex-col gap-3.5 transition-colors ${
                    isSelected
                      ? 'bg-blue-50/60 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Select advertisement ${ad.title}`}
                      checked={isSelected}
                      onChange={() => toggleSelectAd(ad.id)}
                      className="w-4 h-4 mt-1 rounded border-slate-300 dark:border-slate-600 text-blue-600 cursor-pointer shrink-0"
                    />
                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-slate-900 dark:text-slate-100">{ad.title}</h4>
                        {ad.isDemo && (
                          <span className="text-[10px] font-bold uppercase text-blue-700 dark:text-blue-400">
                            DEMO
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2">{ad.description}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
                        <span className="font-medium text-indigo-700 dark:text-indigo-400">{ad.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                          <MapPin className="w-3 h-3 text-rose-500 dark:text-rose-400" />
                          {ad.usCity}, {ad.usState}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700 dark:text-slate-300">{ad.draftStatus}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${
                            ad.publishingStatus === 'Published Manually'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-blue-700 dark:text-blue-400'
                          }`}
                        >
                          {ad.publishingStatus}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-7">
                    {onMarkAdPublished && ad.publishingStatus !== 'Published Manually' && (
                      <button
                        type="button"
                        onClick={() => void handleMarkPublished(ad)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Published
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleManualPublish(ad, true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Queue &amp; Open Browser
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateToNewCity(ad)}
                      title="Duplicate this ad for another US city or state"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg whitespace-nowrap transition-colors"
                    >
                      <CopyPlus className="w-3.5 h-3.5" />
                      Duplicate to City
                    </button>
                    {linked && (
                      <button
                        type="button"
                        onClick={() => onOpenBrowserForAccount(linked, ad)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap transition-colors"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        Open Browser
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleEdit(ad)}
                      aria-label={`Edit advertisement ${ad.title}`}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition-colors"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteClick(ad)}
                      aria-label={`Delete advertisement ${ad.title}`}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">Posting History</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="py-3 px-4">Advertisement</th>
                <th className="py-3 px-4">Account</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-4">Outcome</th>
                <th className="py-3 px-4">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {postingHistory.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No publishing events recorded yet.
                  </td>
                </tr>
              ) : (
                postingHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{item.adTitle}</td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{item.accountEmail}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{item.locationLabel}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{item.method}</td>
                    <td
                      className={`py-3 px-4 font-medium ${
                        item.outcome === 'Completed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.outcome}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(item.createdAtMs).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
