import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, Plus, ShieldOff } from 'lucide-react';
import type { ApiTokenRecord, TokenType } from '../types.ts';
import { validateTokenInput } from '../utils/accountLogic.ts';

interface TokenManagementPageProps {
  tokens: ApiTokenRecord[];
  onCreateToken: (input: {
    tokenReference: string;
    tokenType: TokenType;
    availableQuota: number;
    expiresAt: string;
    isUnlimited?: boolean;
  }) => Promise<void>;
  onRevokeToken: (token: ApiTokenRecord) => Promise<void>;
}

export function TokenManagementPage({
  tokens,
  onCreateToken,
  onRevokeToken,
}: TokenManagementPageProps) {
  const [tokenReference, setTokenReference] = useState('');
  const [tokenType, setTokenType] = useState<TokenType>('MegaPersonals Partner API');
  const [isUnlimited, setIsUnlimited] = useState<boolean>(true);
  const [availableQuota, setAvailableQuota] = useState<number>(999999999);
  const [expiresAt, setExpiresAt] = useState('Never');
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleRevoke = async (tok: ApiTokenRecord) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setRevokingId(tok.id);
    try {
      await onRevokeToken(tok);
      setSuccessMsg(`Revoked token reference "${tok.tokenReference}".`);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to revoke token.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const effectiveQuota = isUnlimited ? 999999999 : availableQuota;
    const effectiveExpiry = isUnlimited ? 'Never' : expiresAt;
    const err = validateTokenInput({
      tokenReference,
      availableQuota: effectiveQuota,
      expiresAt: effectiveExpiry,
    });
    if (err) {
      setErrorMsg(err);
      return;
    }

    setSubmitting(true);
    try {
      await onCreateToken({
        tokenReference,
        tokenType,
        availableQuota: effectiveQuota,
        expiresAt: effectiveExpiry,
        isUnlimited,
      });
      setTokenReference('');
      setSuccessMsg(
        isUnlimited
          ? 'Unlimited API token reference registered.'
          : `API token reference registered (quota: ${effectiveQuota}).`,
      );
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to register token.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              Register Authorized API Credential Reference
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Track authorized integration references, quota budgets, and expiration schedules without storing raw secrets in client state.
            </p>
          </div>
          <KeyRound className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
        </div>

        <form onSubmit={handleSubmit} className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
          <div className="lg:col-span-2">
            <label htmlFor="tok-ref" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Token Reference Name
            </label>
            <input
              id="tok-ref"
              type="text"
              value={tokenReference}
              onChange={(e) => setTokenReference(e.target.value)}
              placeholder="e.g., GMAIL_WORKSPACE_PROD_01"
              className="w-full px-3 py-2.5 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="tok-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Token Type
            </label>
            <select
              id="tok-type"
              value={tokenType}
              onChange={(e) => setTokenType(e.target.value as TokenType)}
              className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="Authorized Gmail OAuth">Authorized Gmail OAuth</option>
              <option value="MegaPersonals Partner API">MegaPersonals Partner API</option>
              <option value="Playwright Session Runner">Playwright Session Runner</option>
              <option value="Webhook Signing">Webhook Signing</option>
            </select>
          </div>

          <div>
            <label htmlFor="tok-quota" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Available Quota
            </label>
            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <input
                  type="checkbox"
                  checked={isUnlimited}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIsUnlimited(next);
                    if (next) {
                      setAvailableQuota(999999999);
                      setExpiresAt('Never');
                    } else {
                      setAvailableQuota(1000);
                      setExpiresAt('2027-12-31');
                    }
                  }}
                  className="rounded border-slate-300 dark:border-slate-600 text-emerald-600"
                />
                Unlimited Quota
              </label>
              {!isUnlimited && (
                <input
                  id="tok-quota"
                  type="number"
                  min={1}
                  value={availableQuota}
                  onChange={(e) => setAvailableQuota(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              )}
            </div>
          </div>

          <div>
            <label htmlFor="tok-exp" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Expiration Date
            </label>
            <input
              id="tok-exp"
              type={isUnlimited ? 'text' : 'date'}
              value={isUnlimited ? 'Never' : expiresAt}
              disabled={isUnlimited}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full px-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60 disabled:text-slate-500 dark:disabled:text-slate-400"
            />
          </div>

          <div className="lg:col-span-5 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex-1 min-w-[200px]">
              {errorMsg && (
                <p className="inline-flex items-center gap-1.5 text-xs text-rose-700 dark:text-rose-400">
                  <AlertCircle className="w-4 h-4" />
                  {errorMsg}
                </p>
              )}
              {successMsg && (
                <p className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  {successMsg}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Add Token Reference
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">API Credentials & Quotas</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="py-3 px-4">Token Reference</th>
                <th className="py-3 px-4">Token Type</th>
                <th className="py-3 px-4">Usage</th>
                <th className="py-3 px-4">Available Quota</th>
                <th className="py-3 px-4">Expiration</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {tokens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No API credential references registered.
                  </td>
                </tr>
              ) : (
                tokens.map((tok) => {
                  const unlimited = Boolean(tok.isUnlimited || tok.availableQuota >= 999999999);
                  const pct =
                    !unlimited && tok.availableQuota > 0
                      ? Math.min(100, Math.round((tok.usageCount / tok.availableQuota) * 100))
                      : 0;
                  return (
                    <tr key={tok.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {tok.tokenReference}
                        {tok.isDemo && (
                          <span className="ml-2 text-[10px] font-sans uppercase text-blue-700 dark:text-blue-400">
                            DEMO
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{tok.tokenType}</td>
                      <td className="py-3 px-4 tabular-nums font-mono text-xs text-slate-700 dark:text-slate-300">
                        {tok.usageCount} {unlimited ? '(Unlimited)' : `(${pct}%)`}
                      </td>
                      <td className="py-3 px-4">
                        {unlimited ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded">
                            ∞ Unlimited
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums font-mono text-xs text-slate-800 dark:text-slate-200">
                              {tok.availableQuota}
                            </span>
                            <div className="w-20 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-blue-600"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-slate-600 dark:text-slate-400">
                        {tok.expiresAt}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2 py-0.5 text-xs font-medium rounded border ${
                            tok.status === 'Active'
                              ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70'
                              : tok.status === 'Revoked'
                                ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70'
                                : 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70'
                          }`}
                        >
                          {tok.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {tok.status !== 'Revoked' && (
                          <button
                            type="button"
                            disabled={revokingId === tok.id}
                            onClick={() => void handleRevoke(tok)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-md transition-colors disabled:opacity-50"
                          >
                            {revokingId === tok.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ShieldOff className="w-3.5 h-3.5" />
                            )}
                            {revokingId === tok.id ? 'Revoking...' : 'Revoke'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
