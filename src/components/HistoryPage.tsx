import { useMemo, useState } from 'react';
import { AlertCircle, Globe, History, Loader2, Power, Search } from 'lucide-react';
import type { ActivityLogRecord, BrowserSessionRecord } from '../types.ts';

interface HistoryPageProps {
  logs: ActivityLogRecord[];
  sessions: BrowserSessionRecord[];
  onInspectSession: (session: BrowserSessionRecord) => void;
  onCloseSession: (session: BrowserSessionRecord) => Promise<void>;
}

export function HistoryPage({
  logs,
  sessions,
  onInspectSession,
  onCloseSession,
}: HistoryPageProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [closingId, setClosingId] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const handleClose = async (sess: BrowserSessionRecord) => {
    setSessionError(null);
    setClosingId(sess.id);
    try {
      await onCloseSession(sess);
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : 'Unable to close browser session.');
    } finally {
      setClosingId(null);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (categoryFilter !== 'All' && log.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.targetLabel.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q)
      );
    });
  }, [logs, categoryFilter, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              Isolated Browser Sessions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tracks Playwright contexts opened per account with isolated cookies and storage.
            </p>
          </div>
          <Globe className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        </div>

        {sessionError && (
          <div
            role="alert"
            className="mx-5 mt-3 flex items-center justify-between gap-2 px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg text-xs text-rose-700 dark:text-rose-300"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {sessionError}
            </span>
            <button
              type="button"
              onClick={() => setSessionError(null)}
              className="font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="py-3 px-4">Account Email</th>
                <th className="py-3 px-4">Isolation Profile</th>
                <th className="py-3 px-4">Session Status</th>
                <th className="py-3 px-4">Portal / Login Status</th>
                <th className="py-3 px-4">Started</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No browser sessions launched yet. Click OPEN BROWSER on any account to start one.
                  </td>
                </tr>
              ) : (
                sessions.map((sess) => (
                  <tr key={sess.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{sess.megaEmail}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {sess.isolationProfile}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-800 dark:text-slate-200">
                      {sess.sessionStatus}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{sess.loginStatus}</td>
                    <td className="py-3 px-4 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {new Date(sess.startedAtMs).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectSession(sess)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-md transition-colors"
                        >
                          Inspect
                        </button>
                        {sess.sessionStatus !== 'Closed' && (
                          <button
                            type="button"
                            disabled={closingId === sess.id}
                            onClick={() => void handleClose(sess)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded-md transition-colors disabled:opacity-50"
                          >
                            {closingId === sess.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Power className="w-3 h-3" />
                            )}
                            {closingId === sess.id ? 'Closing...' : 'Close'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">Activity Audit Logs</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Chronological trail of operator actions</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search logs..."
                aria-label="Search activity logs"
                className="pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter logs by category"
              className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="All">All Categories</option>
              <option value="Provisioning">Provisioning</option>
              <option value="Browser Session">Browser Session</option>
              <option value="Credentials">Credentials</option>
              <option value="Advertisement">Advertisement</option>
              <option value="Token">Token</option>
              <option value="Settings">Settings</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No matching activity logs found.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(log.createdAtMs).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {log.category}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{log.action}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{log.targetLabel}</td>
                    <td className="py-3 px-4 text-xs font-semibold text-slate-700 dark:text-slate-300">{log.status}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{log.details}</td>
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
