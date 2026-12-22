import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Infinity as InfinityIcon,
  Loader2,
  X,
} from 'lucide-react';
import type {
  AccountStatus,
  ManagedAccount,
  PlatformType,
  VerificationStatus,
} from '../types.ts';
import {
  getAccountTokenBalance,
  isValidEmailFormat,
  isValidIpOrProxyAddress,
} from '../utils/accountLogic.ts';
import { TokenCoinBadge } from './TokenCoinBadge.tsx';

interface ViewAccountModalProps {
  account: ManagedAccount;
  maskByDefault?: boolean;
  onRevealPasswords: (account: ManagedAccount) => Promise<{
    gmailPassword: string;
    megaPassword: string;
  }>;
  onOpenBrowser?: (account: ManagedAccount) => void;
  onClose: () => void;
}

export function ViewAccountModal({
  account,
  maskByDefault = false,
  onRevealPasswords,
  onOpenBrowser,
  onClose,
}: ViewAccountModalProps) {
  const [secrets, setSecrets] = useState<{ gmailPassword: string; megaPassword: string } | null>(
    null,
  );
  const [loadingSecrets, setLoadingSecrets] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  useEffect(() => {
    if (maskByDefault) return;
    let cancelled = false;
    setLoadingSecrets(true);
    onRevealPasswords(account)
      .then((data) => {
        if (!cancelled) setSecrets(data);
      })
      .catch((error) => {
        if (!cancelled) {
          setErr(error instanceof Error ? error.message : 'Unable to reveal credentials.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSecrets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [account, maskByDefault, onRevealPasswords]);

  const handleReveal = async () => {
    if (secrets) {
      setSecrets(null);
      return;
    }
    setLoadingSecrets(true);
    setErr(null);
    try {
      const data = await onRevealPasswords(account);
      setSecrets(data);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to reveal credentials.');
    } finally {
      setLoadingSecrets(false);
    }
  };

  const handleCopyToken = async () => {
    if (!account.generatedToken) return;
    try {
      await navigator.clipboard.writeText(account.generatedToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // Ignore clipboard issue
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="view-account-title"
        className="bg-white dark:bg-slate-900 rounded-xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 id="view-account-title" className="font-display font-bold text-slate-900 dark:text-white">
            Account #{account.accountNumber} Profile
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details dialog"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Username</p>
              <p className="font-semibold text-slate-900 dark:text-white">
                {account.username || account.megaEmail.split('@')[0]}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Associated IP</p>
              <p className="font-mono text-slate-900 dark:text-slate-100">{account.associatedIp}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Gmail Address</p>
              <p className="font-medium text-slate-900 dark:text-slate-100 break-all">{account.gmailAddress}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">MegaPersonals Email</p>
              <p className="font-medium text-slate-900 dark:text-slate-100 break-all">{account.megaEmail}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Account Status</p>
              <p className="font-medium text-slate-900 dark:text-slate-100">{account.accountStatus}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Verification Status</p>
              <p className="font-medium text-slate-900 dark:text-slate-100">{account.verificationStatus}</p>
            </div>
          </div>

          <div className="p-3 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                <InfinityIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                Account Tokens
              </p>
              <p className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300 mt-0.5 truncate">
                {account.generatedToken || 'MP-UNL-ACTIVE-INF'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <TokenCoinBadge amount={getAccountTokenBalance(account)} showLabel={false} />
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-md shrink-0"
              >
                {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedToken ? 'Copied' : 'Copy Ref'}
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Account Credentials</p>
              <button
                type="button"
                onClick={() => void handleReveal()}
                disabled={loadingSecrets}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-md"
              >
                {loadingSecrets ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : secrets ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                {secrets ? 'Mask Credentials' : 'Reveal Credentials'}
              </button>
            </div>
            {err && <p className="text-xs text-rose-600 dark:text-rose-400 mb-2">{err}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-xs bg-slate-50 dark:bg-slate-800 p-3 rounded-lg border border-slate-200 dark:border-slate-700">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Gmail Password</span>
                <span className="text-slate-900 dark:text-slate-100 break-all">
                  {secrets ? secrets.gmailPassword : '••••••••••••'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">MegaPersonals Password</span>
                <span className="text-slate-900 dark:text-slate-100 break-all">
                  {secrets ? secrets.megaPassword : '••••••••••••'}
                </span>
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Notes</p>
            <p className="text-slate-700 dark:text-slate-300 mt-0.5">{account.notes || 'No notes recorded.'}</p>
          </div>
        </div>
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          {onOpenBrowser ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBrowser(account);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
            >
              <Globe className="w-4 h-4" />
              Open Browser
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface EditAccountModalProps {
  account: ManagedAccount;
  onSave: (updates: {
    platform: PlatformType;
    username: string;
    gmailAddress: string;
    megaEmail: string;
    associatedIp: string;
    generatedToken: string;
    tokenBalance?: number;
    accountStatus: AccountStatus;
    verificationStatus: VerificationStatus;
    notes: string;
    newGmailPassword?: string;
    newMegaPassword?: string;
  }) => Promise<void>;
  onClose: () => void;
}

export function EditAccountModal({ account, onSave, onClose }: EditAccountModalProps) {
  const [platform, setPlatform] = useState<PlatformType>(account.platform);
  const [username, setUsername] = useState(account.username || account.megaEmail.split('@')[0]);
  const [gmailAddress, setGmailAddress] = useState(account.gmailAddress);
  const [megaEmail, setMegaEmail] = useState(account.megaEmail);
  const [associatedIp, setAssociatedIp] = useState(account.associatedIp);
  const [generatedToken, setGeneratedToken] = useState(account.generatedToken || '');
  const [tokenBalance, setTokenBalance] = useState(String(getAccountTokenBalance(account)));
  const [accountStatus, setAccountStatus] = useState<AccountStatus>(account.accountStatus);
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>(
    account.verificationStatus,
  );
  const [notes, setNotes] = useState(account.notes);
  const [newGmailPassword, setNewGmailPassword] = useState('');
  const [newMegaPassword, setNewMegaPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmailFormat(gmailAddress) || !isValidEmailFormat(megaEmail)) {
      setErr('Enter valid Gmail and MegaPersonals email addresses.');
      return;
    }
    if (!isValidIpOrProxyAddress(associatedIp)) {
      setErr('Enter an IPv4/IPv6 address or proxy address with a port. Do not include proxy credentials.');
      return;
    }
    if (newGmailPassword && newGmailPassword.length < 4) {
      setErr('Gmail password must be at least 4 characters.');
      return;
    }
    if (newMegaPassword && newMegaPassword.length < 4) {
      setErr('MegaPersonals password must be at least 4 characters.');
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      await onSave({
        platform,
        username: username.trim() || megaEmail.split('@')[0],
        gmailAddress: gmailAddress.trim(),
        megaEmail: megaEmail.trim(),
        associatedIp: associatedIp.trim(),
        generatedToken: generatedToken.trim(),
        tokenBalance: Math.min(1000000, Math.max(0, Math.floor(Number(tokenBalance) || 0))),
        accountStatus,
        verificationStatus,
        notes: notes.trim(),
        newGmailPassword: newGmailPassword || undefined,
        newMegaPassword: newMegaPassword || undefined,
      });
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to update account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-account-title"
        className="bg-white dark:bg-slate-900 rounded-xl max-w-xl w-full border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden max-h-[92vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h3 id="edit-account-title" className="font-display font-bold text-slate-900 dark:text-white">
            Edit Account #{account.accountNumber}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit dialog"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-username" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Username
              </label>
              <input
                id="edit-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="edit-token" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Token Reference
              </label>
              <input
                id="edit-token"
                type="text"
                value={generatedToken}
                onChange={(e) => setGeneratedToken(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="edit-token-balance" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Token Balance
              </label>
              <input
                id="edit-token-balance"
                type="number"
                min={0}
                max={1000000}
                value={tokenBalance}
                onChange={(e) => setTokenBalance(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="edit-platform" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Platform
              </label>
              <select
                id="edit-platform"
                value={platform}
                onChange={(e) => setPlatform(e.target.value as PlatformType)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="MegaPersonals + Gmail">MegaPersonals + Gmail</option>
                <option value="MegaPersonals Only">MegaPersonals Only</option>
                <option value="Gmail Authorized Sync">Gmail Authorized Sync</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-ip" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Associated IP
              </label>
              <input
                id="edit-ip"
                type="text"
                value={associatedIp}
                onChange={(e) => setAssociatedIp(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="edit-gmail" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Gmail Address
              </label>
              <input
                id="edit-gmail"
                type="email"
                value={gmailAddress}
                onChange={(e) => setGmailAddress(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="edit-mega" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                MegaPersonals Email
              </label>
              <input
                id="edit-mega"
                type="email"
                value={megaEmail}
                onChange={(e) => setMegaEmail(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="edit-status" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Account Status
              </label>
              <select
                id="edit-status"
                value={accountStatus}
                onChange={(e) => setAccountStatus(e.target.value as AccountStatus)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="Active">Active</option>
                <option value="Pending">Pending</option>
                <option value="Paused">Paused</option>
                <option value="Failed">Failed</option>
                <option value="Disabled">Disabled</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-verif" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Verification Status
              </label>
              <select
                id="edit-verif"
                value={verificationStatus}
                onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="Verified">Verified</option>
                <option value="Pending Verification">Pending Verification</option>
                <option value="Manual Check Required">Manual Check Required</option>
                <option value="Unverified">Unverified</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-new-gmail-pw" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Update Gmail Password (Optional)
              </label>
              <input
                id="edit-new-gmail-pw"
                type="password"
                value={newGmailPassword}
                onChange={(e) => setNewGmailPassword(e.target.value)}
                placeholder="Leave blank to keep existing"
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="edit-new-mega-pw" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Update Mega Password (Optional)
              </label>
              <input
                id="edit-new-mega-pw"
                type="password"
                value={newMegaPassword}
                onChange={(e) => setNewMegaPassword(e.target.value)}
                placeholder="Leave blank to keep existing"
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-notes" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Notes
            </label>
            <textarea
              id="edit-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          {err && <p className="text-xs text-rose-600 dark:text-rose-400">{err}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface DeleteAccountModalProps {
  account: ManagedAccount;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function DeleteAccountModal({ account, onConfirm, onClose }: DeleteAccountModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleDelete = async () => {
    setDeleting(true);
    setErr(null);
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to delete account record.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-account-title"
        className="bg-white dark:bg-slate-900 rounded-xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-lg p-6"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 id="delete-account-title" className="font-display font-bold text-slate-900 dark:text-white">
              Delete Account #{account.accountNumber}?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              This will permanently remove <span className="font-medium text-slate-900 dark:text-white">{account.megaEmail}</span> and its encrypted credential record.
            </p>
          </div>
        </div>
        {err && (
          <p role="alert" className="mt-4 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2">
            {err}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-6">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleDelete()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-60"
          >
            {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
            Delete Record
          </button>
        </div>
      </div>
    </div>
  );
}
