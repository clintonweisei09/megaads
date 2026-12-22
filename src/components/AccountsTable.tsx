import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Filter,
  Globe,
  List,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AccountStatus, ManagedAccount } from '../types.ts';
import {
  filterAndSortAccounts,
  getAccountTokenBalance,
  paginateItems,
  type SortDirection,
  type SortField,
} from '../utils/accountLogic.ts';
import { buildAccountsCsv } from '../utils/bulkImport.ts';
import { TokenCoinBadge } from './TokenCoinBadge.tsx';

interface AccountsTableProps {
  accounts: ManagedAccount[];
  loading: boolean;
  rowsPerPage: number;
  maskByDefault: boolean;
  statusFilter: AccountStatus | 'All';
  onStatusFilterChange: (next: AccountStatus | 'All') => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  onRefresh: () => void;
  onRevealPasswords: (account: ManagedAccount) => Promise<{
    gmailPassword: string;
    megaPassword: string;
  }>;
  onOpenBrowser: (account: ManagedAccount) => void;
  onOpenBulkImport?: () => void;
  demoCount?: number;
  onDeleteDemoAccounts?: () => Promise<unknown>;
  onBulkUpdateStatus?: (selected: ManagedAccount[], status: AccountStatus) => Promise<void>;
  onBulkDelete?: (selected: ManagedAccount[]) => Promise<void>;
  onViewDetails: (account: ManagedAccount) => void;
  onEdit: (account: ManagedAccount) => void;
  onDelete: (account: ManagedAccount) => void;
  onAdjustTokens?: (account: ManagedAccount, delta: number) => Promise<void>;
  readOnly?: boolean;
}

const STATUS_BADGE_MAP: Record<AccountStatus, string> = {
  Active: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800',
  Pending: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800',
  Paused: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800',
  Failed: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800',
  Disabled: 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
};

function CopyMiniButton({
  value,
  label,
  copiedKey,
  onCopy,
}: {
  value?: string;
  label: string;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}) {
  if (!value) return null;
  const isCopied = copiedKey === label;
  return (
    <button
      type="button"
      onClick={() => onCopy(label, value)}
      title={isCopied ? 'Copied!' : `Copy ${label.split(':')[1] || 'value'}`}
      aria-label={`Copy ${label.split(':')[1] || 'value'}`}
      className="p-0.5 text-slate-400 hover:text-blue-600 rounded shrink-0"
    >
      {isCopied ? (
        <Check className="w-2.5 h-2.5 text-emerald-600" />
      ) : (
        <Copy className="w-2.5 h-2.5" />
      )}
    </button>
  );
}

export function AccountsTable({
  accounts,
  loading,
  rowsPerPage,
  maskByDefault,
  statusFilter,
  onStatusFilterChange,
  searchInputRef,
  onRefresh,
  onRevealPasswords,
  onOpenBrowser,
  onOpenBulkImport,
  demoCount = 0,
  onDeleteDemoAccounts,
  onBulkUpdateStatus,
  onBulkDelete,
  onViewDetails,
  onEdit,
  onDelete,
  onAdjustTokens,
  readOnly = false,
}: AccountsTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [clearingDemo, setClearingDemo] = useState(false);
  const [sortField, setSortField] = useState<SortField>('accountNumber');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);
  const [showAllPasswords, setShowAllPasswords] = useState(!maskByDefault);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [revealedMap, setRevealedMap] = useState<
    Record<string, { gmailPassword: string; megaPassword: string }>
  >({});
  const [failedRevealKeys, setFailedRevealKeys] = useState<Set<string>>(new Set());
  const [revealingId, setRevealingId] = useState<string | null>(null);
  const [revealError, setRevealError] = useState<string | null>(null);

  const getCredentialKey = (acc: ManagedAccount) => `${acc.id}:${acc.updatedAtMs}`;

  useEffect(() => {
    setShowAllPasswords(!maskByDefault);
    if (maskByDefault) {
      setRevealedMap({});
    }
  }, [maskByDefault]);

  useEffect(() => {
    const validIds = new Set(accounts.map((a) => a.id));
    setSelectedIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [accounts]);

  const processed = useMemo(
    () =>
      filterAndSortAccounts(
        accounts,
        searchQuery,
        statusFilter,
        sortField,
        sortDirection,
      ),
    [accounts, searchQuery, statusFilter, sortField, sortDirection],
  );

  const paginated = useMemo(
    () => paginateItems(processed, page, rowsPerPage),
    [processed, page, rowsPerPage],
  );

  useEffect(() => {
    if (!showAllPasswords || paginated.items.length === 0) return;
    let cancelled = false;
    const missing = paginated.items.filter(
      (acc) => !revealedMap[acc.id] && !failedRevealKeys.has(getCredentialKey(acc)),
    );
    if (missing.length === 0) return;

    void (async () => {
      const updates: Record<string, { gmailPassword: string; megaPassword: string }> = {};
      const newFailures: string[] = [];
      for (const acc of missing) {
        try {
          const secrets = await onRevealPasswords(acc);
          if (cancelled) return;
          updates[acc.id] = secrets;
        } catch {
          if (cancelled) return;
          newFailures.push(getCredentialKey(acc));
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setRevealedMap((prev) => ({ ...prev, ...updates }));
      }
      if (!cancelled && newFailures.length > 0) {
        setFailedRevealKeys((prev) => {
          const next = new Set(prev);
          for (const key of newFailures) next.add(key);
          return next;
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [showAllPasswords, paginated.items, revealedMap, failedRevealKeys, onRevealPasswords]);

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1400);
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setPage(1);
  };

  const handleToggleReveal = async (account: ManagedAccount) => {
    if (revealedMap[account.id]) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[account.id];
        return next;
      });
      return;
    }
    setRevealError(null);
    setRevealingId(account.id);
    const credKey = getCredentialKey(account);
    try {
      const secrets = await onRevealPasswords(account);
      setRevealedMap((prev) => ({ ...prev, [account.id]: secrets }));
      setFailedRevealKeys((prev) => {
        if (!prev.has(credKey)) return prev;
        const next = new Set(prev);
        next.delete(credKey);
        return next;
      });
    } catch (error) {
      setFailedRevealKeys((prev) => {
        const next = new Set(prev);
        next.add(credKey);
        return next;
      });
      setRevealError(
        error instanceof Error ? error.message : 'Unable to reveal credentials.',
      );
    } finally {
      setRevealingId(null);
    }
  };

  const pageIds = paginated.items.map((a) => a.id);
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const selectedAccounts = useMemo(
    () => accounts.filter((a) => selectedIds.has(a.id)),
    [accounts, selectedIds],
  );

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkExport = () => {
    const csv = buildAccountsCsv(selectedAccounts);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `megapersonals-selected-${selectedAccounts.length}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const runBulkAction = async (fn: () => Promise<void>) => {
    setBulkBusy(true);
    setRevealError(null);
    try {
      await fn();
      setSelectedIds(new Set());
    } catch (error) {
      setRevealError(error instanceof Error ? error.message : 'Bulk account action failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const formatDate = (ms: number) =>
    new Date(ms).toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
    });

  const startIndex =
    paginated.totalItems === 0 ? 0 : (paginated.currentPage - 1) * rowsPerPage + 1;
  const endIndex = Math.min(paginated.currentPage * rowsPerPage, paginated.totalItems);

  const handleConfirmClearDemo = async () => {
    if (!onDeleteDemoAccounts) return;
    setClearingDemo(true);
    setRevealError(null);
    try {
      await onDeleteDemoAccounts();
      setConfirmClearDemo(false);
      setSelectedIds(new Set());
    } catch (error) {
      setRevealError(error instanceof Error ? error.message : 'Unable to delete demo accounts.');
    } finally {
      setClearingDemo(false);
    }
  };

  const handleTokenIncrement = async (acc: ManagedAccount, delta: number) => {
    if (!onAdjustTokens) return;
    setRevealError(null);
    try {
      await onAdjustTokens(acc, delta);
    } catch (error) {
      setRevealError(error instanceof Error ? error.message : 'Unable to update token balance.');
    }
  };

  const handleToggleAllPasswords = () => {
    setShowAllPasswords((prev) => {
      const next = !prev;
      if (!next) {
        setRevealedMap({});
      }
      return next;
    });
  };

  return (
    <section
      aria-label="Generated Accounts Table"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden transition-colors duration-200"
    >
      <div className="p-3 sm:px-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div           className="w-7 h-7 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <List className="w-3.5 h-3.5" />
          </div>
          <div>
            <h2 className="text-sm font-display font-bold text-rose-800 dark:text-rose-300 leading-tight">
              Account Details
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {processed.length} account(s) · Copy icons &amp; Unlimited Tokens
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative w-[132px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              aria-label="Search accounts"
              placeholder="Search user, email..."
              className="w-full pl-7 pr-2 py-1.5 text-[11px] bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-slate-900"
            />
          </div>

          {onOpenBulkImport && (
            <button
              type="button"
              onClick={onOpenBulkImport}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              Import
            </button>
          )}

          {onDeleteDemoAccounts && demoCount > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearDemo((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Delete Demo ({demoCount})
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleAllPasswords}
            className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              showAllPasswords
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            {showAllPasswords ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            {showAllPasswords ? 'Mask PW' : 'Show PW'}
          </button>

          <button
            type="button"
            onClick={() => setShowFilterMenu((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Filter className="w-3 h-3" />
            Filter{statusFilter !== 'All' ? `: ${statusFilter}` : ''}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh accounts table"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {confirmClearDemo && (
        <div
          role="alertdialog"
          aria-label="Confirm delete demo accounts"
          className="px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/70 border-b border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="text-rose-900 dark:text-rose-100 font-medium">
            Remove all <strong>{demoCount} DEMO account(s)</strong> and sample ads/tokens? Your real added accounts will be kept.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={clearingDemo}
              onClick={() => void handleConfirmClearDemo()}
              className="inline-flex items-center gap-1 px-3 py-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-semibold rounded-md cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              {clearingDemo ? 'Deleting...' : 'Confirm Delete Demo'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearDemo(false)}
              className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {selectedAccounts.length > 0 && (
        <div className="px-3.5 py-2 bg-blue-50 dark:bg-blue-950/60 border-b border-blue-200 dark:border-blue-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-blue-900 dark:text-blue-200">
            Bulk actions · {selectedAccounts.length} account{selectedAccounts.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {onBulkUpdateStatus && (
              <>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    void runBulkAction(() => onBulkUpdateStatus(selectedAccounts, 'Active'))
                  }
                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded"
                >
                  Mark Active
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    void runBulkAction(() => onBulkUpdateStatus(selectedAccounts, 'Paused'))
                  }
                  className="px-2 py-1 bg-sky-600 hover:bg-sky-700 text-white font-semibold rounded"
                >
                  Mark Paused
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    void runBulkAction(() => onBulkUpdateStatus(selectedAccounts, 'Pending'))
                  }
                  className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded"
                >
                  Mark Pending
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    void runBulkAction(() => onBulkUpdateStatus(selectedAccounts, 'Disabled'))
                  }
                  className="px-2 py-1 bg-slate-600 hover:bg-slate-700 text-white font-semibold rounded"
                >
                  Mark Disabled
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleBulkExport}
              className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 font-medium rounded"
            >
              <Download className="w-3 h-3" />
              Export CSV
            </button>
            {onBulkDelete && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkAction(() => onBulkDelete(selectedAccounts))}
                className="inline-flex items-center gap-1 px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded"
              >
                <Trash2 className="w-3 h-3" />
                Delete Selected
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {showFilterMenu && (
        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600 dark:text-slate-300 mr-1">Account Status:</span>
          {(['All', 'Active', 'Pending', 'Paused', 'Failed', 'Disabled'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                onStatusFilterChange(st);
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      )}

      {revealError && (
        <div
          role="alert"
          className="px-4 py-2 bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
        >
          <span>{revealError}</span>
          <button
            type="button"
            onClick={() => setRevealError(null)}
            className="font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table
          className={`w-full ${readOnly ? 'min-w-[1180px] text-[11px]' : ''} text-left border-collapse`}
        >
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[9.5px] leading-tight font-semibold text-slate-600 dark:text-slate-300">
              {!readOnly && (
                <th className="py-2 pl-2 pr-0.5 w-6">
                  <input
                    type="checkbox"
                    aria-label="Select all accounts on page"
                    checked={allOnPageSelected}
                    onChange={toggleSelectAllOnPage}
                    className="w-3 h-3 rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                </th>
              )}
              <th className="py-2 px-0.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => toggleSort('accountNumber')}
                  className="inline-flex items-center gap-0.5 hover:text-slate-900"
                >
                  #
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                </button>
              </th>
              <th className="py-2 px-0.5">User</th>
              <th className="py-2 px-0.5">
                <button
                  type="button"
                  onClick={() => toggleSort('gmailAddress')}
                  className="inline-flex items-center gap-0.5 text-left hover:text-slate-900"
                >
                  <span>Gmail</span>
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                </button>
              </th>
              <th className="py-2 px-0.5">Gmail PW</th>
              <th className="py-2 px-0.5">
                <button
                  type="button"
                  onClick={() => toggleSort('megaEmail')}
                  className="inline-flex items-center gap-0.5 text-left hover:text-slate-900"
                >
                  <span>Mega Email</span>
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                </button>
              </th>
              <th className="py-2 px-0.5">Mega PW</th>
              <th className="py-2 px-0.5">Tokens</th>
              <th className="py-2 px-0.5">
                <button
                  type="button"
                  onClick={() => toggleSort('associatedIp')}
                  className="inline-flex items-center gap-0.5 text-left hover:text-slate-900"
                >
                  <span>IP / Proxy</span>
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                </button>
              </th>
              <th className="py-2 px-0.5">
                <button
                  type="button"
                  onClick={() => toggleSort('accountStatus')}
                  className="inline-flex items-center gap-0.5 text-left hover:text-slate-900"
                >
                  <span>Status</span>
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                </button>
              </th>
              <th className="py-2 px-0.5">
                <button
                  type="button"
                  onClick={() => toggleSort('verificationStatus')}
                  className="inline-flex items-center gap-0.5 text-left hover:text-slate-900"
                >
                  <span>Verified</span>
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                </button>
              </th>
              {!readOnly && <th className="py-2 px-0.5">Browser</th>}
              <th className="py-2 px-0.5">
                <button
                  type="button"
                  onClick={() => toggleSort('createdAtMs')}
                  className="inline-flex items-center gap-0.5 text-left hover:text-slate-900"
                >
                  <span>Date</span>
                  <ArrowUpDown className="w-2.5 h-2.5 shrink-0" />
                </button>
              </th>
              {!readOnly && <th className="py-2 pl-0.5 pr-2 whitespace-nowrap text-right">Actions</th>}
            </tr>
          </thead>

          <tbody
            className={`divide-y divide-slate-200 dark:divide-slate-800 ${
              readOnly ? 'text-[11px]' : 'text-[9.5px]'
            }`}
          >
            {loading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={`skel-${idx}`} className="animate-pulse">
                  <td colSpan={readOnly ? 11 : 14} className="py-3 px-2">
                    <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-full" />
                  </td>
                </tr>
              ))
            ) : paginated.items.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 11 : 14} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400 text-sm">
                  {accounts.length === 0
                    ? 'No accounts yet. Add your Google/MegaPersonals accounts above or click Import.'
                    : 'No accounts match your current search or filter criteria.'}
                </td>
              </tr>
            ) : (
              paginated.items.map((acc) => {
                const revealed = revealedMap[acc.id];
                const isRevealed = Boolean(revealed);
                const needsResave = !isRevealed && failedRevealKeys.has(getCredentialKey(acc));
                const isSelected = selectedIds.has(acc.id);
                return (
                  <tr
                    key={acc.id}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    {!readOnly && (
                      <td className="py-2 pl-2 pr-0.5">
                        <input
                          type="checkbox"
                          aria-label={`Select account ${acc.accountNumber}`}
                          checked={isSelected}
                          onChange={() => toggleSelectOne(acc.id)}
                          className="w-3 h-3 rounded border-slate-300 dark:border-slate-600 text-blue-600 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="py-2 px-0.5 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {acc.accountNumber}
                    </td>
                    <td
                      className={`py-2 px-0.5 font-semibold text-slate-900 dark:text-slate-100 ${
                        readOnly ? 'max-w-[180px]' : 'max-w-[56px]'
                      } truncate`}
                      title={acc.username}
                    >
                      {acc.username || acc.megaEmail.split('@')[0]}
                    </td>
                    <td className="py-2 px-0.5 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        <span
                          className={readOnly ? 'max-w-[180px] truncate' : 'max-w-[56px] truncate'}
                          title={acc.gmailAddress}
                        >
                          {acc.gmailAddress}
                        </span>
                        <CopyMiniButton
                          value={acc.gmailAddress}
                          label={`${acc.id}:Gmail`}
                          copiedKey={copiedKey}
                          onCopy={handleCopy}
                        />
                      </div>
                    </td>
                    <td className="py-2 px-0.5 font-mono text-[9px] text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        {needsResave && !readOnly ? (
                          <button
                            type="button"
                            onClick={() => onEdit(acc)}
                            title="Encrypted with an older key — click to re-save password permanently"
                            className="px-1 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[8.5px] font-sans font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60"
                          >
                            Re-save
                          </button>
                        ) : (
                          <>
                            <span
                              className={
                                readOnly
                                  ? 'max-w-[130px] truncate select-all'
                                  : 'max-w-[44px] truncate select-all'
                              }
                              title={revealed?.gmailPassword}
                            >
                              {isRevealed ? revealed?.gmailPassword : '••••••'}
                            </span>
                            {isRevealed && (
                              <CopyMiniButton
                                value={revealed?.gmailPassword}
                                label={`${acc.id}:Gmail PW`}
                                copiedKey={copiedKey}
                                onCopy={handleCopy}
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => void handleToggleReveal(acc)}
                              disabled={revealingId === acc.id}
                              aria-label={
                                isRevealed
                                  ? `Hide passwords for account ${acc.accountNumber}`
                                  : `Reveal passwords for account ${acc.accountNumber}`
                              }
                              className="p-0.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded"
                            >
                              {isRevealed ? (
                                <EyeOff className="w-2.5 h-2.5" />
                              ) : (
                                <Eye className="w-2.5 h-2.5" />
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-0.5 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        <span
                          className={readOnly ? 'max-w-[180px] truncate' : 'max-w-[56px] truncate'}
                          title={acc.megaEmail}
                        >
                          {acc.megaEmail}
                        </span>
                        <CopyMiniButton
                          value={acc.megaEmail}
                          label={`${acc.id}:Mega Email`}
                          copiedKey={copiedKey}
                          onCopy={handleCopy}
                        />
                      </div>
                    </td>
                    <td className="py-2 px-0.5 font-mono text-[9px] text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        {needsResave && !readOnly ? (
                          <button
                            type="button"
                            onClick={() => onEdit(acc)}
                            title="Encrypted with an older key — click to re-save password permanently"
                            className="px-1 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[8.5px] font-sans font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60"
                          >
                            Re-save
                          </button>
                        ) : (
                          <>
                            <span
                              className={
                                readOnly
                                  ? 'max-w-[130px] truncate select-all'
                                  : 'max-w-[44px] truncate select-all'
                              }
                              title={revealed?.megaPassword}
                            >
                              {isRevealed ? revealed?.megaPassword : '••••••'}
                            </span>
                            {isRevealed && (
                              <CopyMiniButton
                                value={revealed?.megaPassword}
                                label={`${acc.id}:Mega PW`}
                                copiedKey={copiedKey}
                                onCopy={handleCopy}
                              />
                            )}
                          </>
                        )}
                      </div>
                    </td>
                    <td
                      className="py-2 px-0.5 whitespace-nowrap"
                      title={`Balance: ${getAccountTokenBalance(acc)} Tokens · Ref: ${acc.generatedToken || 'UNLIMITED'}`}
                    >
                      <TokenCoinBadge
                        amount={getAccountTokenBalance(acc)}
                        size="compact"
                        onAdd={
                          readOnly
                            ? undefined
                            : onAdjustTokens
                              ? () => void handleTokenIncrement(acc, 5)
                              : () => onEdit(acc)
                        }
                        addTitle={
                          onAdjustTokens
                            ? 'Add 5 tokens (click Edit to set exact balance)'
                            : 'Edit token balance'
                        }
                      />
                    </td>
                    <td
                      className={`py-2 px-0.5 font-mono tabular-nums text-[9px] text-slate-700 dark:text-slate-300 ${
                        readOnly ? 'max-w-[200px]' : 'max-w-[60px]'
                      } truncate whitespace-nowrap`}
                      title={acc.associatedIp}
                    >
                      {acc.associatedIp}
                    </td>
                    <td className="py-2 px-0.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-1 py-0.5 text-[8.5px] font-medium rounded border ${STATUS_BADGE_MAP[acc.accountStatus]}`}
                      >
                        {acc.accountStatus}
                      </span>
                    </td>
                    <td
                      className="py-2 px-0.5 text-[8.5px] font-medium text-slate-700 dark:text-slate-300 max-w-[44px] leading-tight truncate"
                      title={acc.verificationStatus}
                    >
                      {acc.verificationStatus}
                    </td>
                    {!readOnly && (
                      <td className="py-2 px-0.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenBrowser(acc)}
                          aria-label={`Open browser for ${acc.megaEmail}`}
                          className="inline-flex items-center gap-0.5 px-1.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[8px] font-semibold rounded transition-colors whitespace-nowrap shadow-xs cursor-pointer"
                        >
                          <Globe className="w-2.5 h-2.5 shrink-0" />
                          OPEN BROWSER
                        </button>
                      </td>
                    )}
                    <td className="py-2 px-0.5 text-[8.5px] text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDate(acc.createdAtMs)}
                    </td>
                    {!readOnly && (
                      <td className="py-2 pl-0.5 pr-2 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-0">
                          <button
                            type="button"
                            onClick={() => onViewDetails(acc)}
                            aria-label={`View details for account ${acc.accountNumber}`}
                            className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded transition-colors"
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(acc)}
                            aria-label={`Edit account ${acc.accountNumber}`}
                            className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded transition-colors"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(acc)}
                            aria-label={`Delete account ${acc.accountNumber}`}
                            className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
        <span className="tabular-nums">
          Showing {startIndex} to {endIndex} of {paginated.totalItems} entries
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={paginated.currentPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Previous
          </button>
          <span className="px-2.5 py-1.5 bg-blue-600 text-white font-semibold rounded-md tabular-nums">
            {paginated.currentPage}
          </span>
          <button
            type="button"
            disabled={paginated.currentPage >= paginated.totalPages}
            onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
