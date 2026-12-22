import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  Infinity as InfinityIcon,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { ManagedAccount, PlatformType } from '../types.ts';
import { parseBulkAccountsText, type BulkImportCandidate } from '../utils/bulkImport.ts';
import { US_STATES_CATALOG } from '../utils/locations.ts';

interface BulkImportModalProps {
  existingAccounts: ManagedAccount[];
  defaultPlatform: PlatformType;
  onImport: (
    rows: BulkImportCandidate[],
    options: {
      platform: PlatformType;
      markVerified: boolean;
      autoQueueAd?: boolean;
      adState?: string;
      adCity?: string;
    },
  ) => Promise<ManagedAccount[]>;
  onClose: () => void;
  sharedStorage?: boolean;
}

const SAMPLE_PASTE = `miami_01,miami01@gmail.com,GmailPass#1,miami01@gmail.com,MegaPass#1,198.51.100.21
dallas02@gmail.com:DallasPass#2
la_host03|la03@gmail.com|LaPass#3|203.0.113.34`;

export function BulkImportModal({
  existingAccounts,
  defaultPlatform,
  onImport,
  onClose,
  sharedStorage = false,
}: BulkImportModalProps) {
  const [mode, setMode] = useState<'paste' | 'csv'>('paste');
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [platform, setPlatform] = useState<PlatformType>(defaultPlatform);
  const [markVerified, setMarkVerified] = useState(true);
  const [autoQueueAd, setAutoQueueAd] = useState(true);
  const [adState, setAdState] = useState('');
  const [adCity, setAdCity] = useState('');
  const [defaultIp, setDefaultIp] = useState('198.51.100.10');
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultCount, setResultCount] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cityOptions = useMemo(() => {
    if (!adState) return [];
    return US_STATES_CATALOG.find((s) => s.stateName === adState)?.cities ?? [];
  }, [adState]);

  const existingEmails = useMemo(
    () => existingAccounts.map((a) => a.megaEmail).filter(Boolean),
    [existingAccounts],
  );

  const parsed = useMemo(
    () =>
      parseBulkAccountsText(rawText, {
        defaultIp,
        existingEmails,
        requireGmail: platform !== 'MegaPersonals Only',
      }),
    [rawText, defaultIp, existingEmails, platform],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    setErrorMsg(null);
    setResultCount(null);
    setFileName(file.name);
    setRawText('');
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (!content.trim()) {
        setRawText('');
        setErrorMsg('The selected file is empty or could not be read as text.');
        return;
      }
      setRawText(content);
    };
    reader.onerror = () => {
      setRawText('');
      setErrorMsg('Unable to read CSV file.');
    };
    reader.onabort = () => {
      setRawText('');
      setErrorMsg('CSV file reading was cancelled.');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleImport = async () => {
    if (parsed.valid.length === 0) {
      setErrorMsg('Add at least one valid account row before importing.');
      return;
    }
    setErrorMsg(null);
    setImporting(true);
    try {
      const created = await onImport(parsed.valid, {
        platform,
        markVerified,
        autoQueueAd: (sharedStorage || autoQueueAd) && platform !== 'Gmail Authorized Sync',
        adState: !sharedStorage && autoQueueAd && adState ? adState : undefined,
        adCity: !sharedStorage && autoQueueAd && adState && adCity ? adCity : undefined,
      });
      setResultCount(created.length);
      setRawText('');
      setFileName(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-import-title"
        className="bg-white dark:bg-slate-900 rounded-xl max-w-3xl w-full border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[#0F1E36] text-white shrink-0">
          <div>
            <h3 id="bulk-import-title" className="font-display font-bold text-base">
              Bulk Import Existing Accounts
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Paste a list or upload a CSV of existing authorized accounts — unlimited tokens are generated automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk import modal"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setMode('paste')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  mode === 'paste'
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                Paste List
              </button>
              <button
                type="button"
                onClick={() => setMode('csv')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  mode === 'csv'
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Upload CSV
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMode('paste');
                setRawText(SAMPLE_PASTE);
                setResultCount(null);
              }}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300"
            >
              Insert sample format
            </button>
          </div>

          {mode === 'paste' ? (
            <div className="space-y-1.5">
              <label htmlFor="bulk-paste-area" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Account Lines (one per line)
              </label>
              <textarea
                id="bulk-paste-area"
                rows={6}
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  setResultCount(null);
                }}
                placeholder="Supported formats:&#10;email:password&#10;username|email|password|ip&#10;username,gmail,gmailPassword,megaEmail,megaPassword,ip"
                className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          ) : (
            <div className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center bg-slate-50/70 dark:bg-slate-800/50 space-y-2">
              <Upload className="w-7 h-7 text-blue-600 dark:text-blue-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {fileName ? `Loaded: ${fileName}` : 'Choose a CSV or TXT file'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports named columns in any order, including username, Gmail/Mega emails and passwords, and IP. A simple Email Address, Password, IP Address CSV also works.
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                MegaPersonals Only imports may omit the Gmail columns.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 rounded-lg"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Select CSV File
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="bulk-platform" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Platform
              </label>
              <select
                id="bulk-platform"
                value={platform}
                onChange={(e) => setPlatform(e.target.value as PlatformType)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="MegaPersonals + Gmail">MegaPersonals + Gmail</option>
                <option value="MegaPersonals Only">MegaPersonals Only</option>
                <option value="Gmail Authorized Sync">Gmail Authorized Sync</option>
              </select>
            </div>
            <div>
              <label htmlFor="bulk-ip" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Default IP (when omitted in row)
              </label>
              <input
                id="bulk-ip"
                type="text"
                value={defaultIp}
                onChange={(e) => setDefaultIp(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={markVerified}
                onChange={(e) => setMarkVerified(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600"
              />
              <span>Mark imported accounts as Active &amp; Verified immediately</span>
            </label>

            {sharedStorage ? (
              <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
                {platform === 'Gmail Authorized Sync'
                  ? 'Gmail-only imports do not create MegaPersonals ad drafts.'
                  : 'A Ready ad draft will be created for each imported MegaPersonals account and saved with the shared workspace accounts.'}
              </p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 rounded-lg px-3 py-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-indigo-900 dark:text-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoQueueAd}
                  onChange={(e) => setAutoQueueAd(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600"
                />
                <span>Auto-queue a Women Seeking Men ad draft for each imported account</span>
              </label>

              {autoQueueAd && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="Bulk import target US state"
                    value={adState}
                    onChange={(e) => {
                      const next = e.target.value;
                      setAdState(next);
                      const preset = US_STATES_CATALOG.find((s) => s.stateName === next)?.cities ?? [];
                      setAdCity(preset[0] ?? '');
                    }}
                    className="px-2 py-1 text-[11px] bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                  >
                    <option value="">Auto-rotate US cities</option>
                    {US_STATES_CATALOG.map((st) => (
                      <option key={st.stateCode} value={st.stateName}>
                        {st.stateName} ({st.stateCode})
                      </option>
                    ))}
                  </select>
                  {adState && cityOptions.length > 0 && (
                    <select
                      aria-label="Bulk import target US city"
                      value={adCity}
                      onChange={(e) => setAdCity(e.target.value)}
                      className="px-2 py-1 text-[11px] bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                    >
                      {cityOptions.map((c) => (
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
          </div>

          {rawText.trim().length > 0 && (
            <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Preview: <span className="text-emerald-700 dark:text-emerald-400">{parsed.valid.length} valid</span>
                  {parsed.invalid.length > 0 && (
                    <>
                      {' · '}
                      <span className="text-rose-700 dark:text-rose-400">{parsed.invalid.length} skipped</span>
                    </>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-indigo-700 dark:text-indigo-400 font-medium">
                  <InfinityIcon className="w-3.5 h-3.5" />
                  1 Unlimited token per row
                </span>
              </div>

              <div className="max-h-44 overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50/60 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2.5">Row</th>
                      <th className="py-1.5 px-2.5">Username</th>
                      <th className="py-1.5 px-2.5">Email</th>
                      <th className="py-1.5 px-2.5">IP</th>
                      <th className="py-1.5 px-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {[...parsed.valid, ...parsed.invalid]
                      .sort((a, b) => a.rowNumber - b.rowNumber)
                      .slice(0, 50)
                      .map((row) => (
                        <tr key={`prev-${row.rowNumber}`} className={row.error ? 'bg-rose-50/60 dark:bg-rose-950/40' : ''}>
                          <td className="py-1.5 px-2.5 font-mono text-slate-500 dark:text-slate-400">{row.rowNumber}</td>
                          <td className="py-1.5 px-2.5 font-medium text-slate-900 dark:text-slate-100">
                            {row.username || '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-700 dark:text-slate-300 truncate max-w-[180px]">
                            {row.megaEmail || row.rawLine}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono text-slate-600 dark:text-slate-400">{row.associatedIp}</td>
                          <td className="py-1.5 px-2.5">
                            {row.error ? (
                              <span className="text-rose-700 dark:text-rose-400 font-medium">{row.error}</span>
                            ) : (
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">Ready</span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {resultCount !== null && (
            <div className="flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                Successfully imported {resultCount} account(s) to your central dashboard with unlimited tokens
                {sharedStorage ? '.' : autoQueueAd ? ' and auto-queued Women Seeking Men ad draft(s).' : '.'}
              </span>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            {resultCount !== null ? 'Done' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={importing || parsed.valid.length === 0}
            onClick={() => void handleImport()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2"
          >
            {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Import {parsed.valid.length} Account{parsed.valid.length === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </div>
  );
}
