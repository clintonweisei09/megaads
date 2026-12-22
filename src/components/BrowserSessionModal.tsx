import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Check,
  CheckCircle2,
  Copy,
  CornerDownLeft,
  FileText,
  Globe,
  KeyRound,
  Keyboard,
  Loader2,
  Megaphone,
  MousePointerClick,
  Power,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AdvertisementRecord, BrowserSessionRecord, ManagedAccount } from '../types.ts';

export type ModalBrowserInteraction =
  | { type: 'click'; x: number; y: number }
  | { type: 'type'; text: string; submit?: boolean }
  | { type: 'key'; key: 'Enter' | 'Tab' | 'Backspace' | 'Escape' | 'ArrowDown' | 'ArrowUp' }
  | { type: 'scroll'; deltaY: number }
  | { type: 'navigate'; target: 'login' | 'home' | 'posts' | 'postAdd' | 'back' }
  | { type: 'fillCredentials'; email: string; megaPasswordEncrypted?: string; password?: string }
  | { type: 'fillAd'; title: string; description: string; locationLabel?: string };

interface BrowserSessionModalProps {
  session: BrowserSessionRecord | null;
  account?: ManagedAccount | null;
  ads?: AdvertisementRecord[];
  initialAdId?: string;
  launching: boolean;
  launchError: string | null;
  onRefresh: (session: BrowserSessionRecord) => Promise<BrowserSessionRecord>;
  onInteract?: (
    session: BrowserSessionRecord,
    action: ModalBrowserInteraction,
  ) => Promise<BrowserSessionRecord>;
  onRecordManualPublish?: (
    ad: AdvertisementRecord,
    accountEmail: string,
    notes: string,
  ) => Promise<void>;
  onCloseSession: (session: BrowserSessionRecord) => Promise<void>;
  onDismiss: () => void;
}

export function BrowserSessionModal({
  session,
  account,
  ads = [],
  initialAdId,
  launching,
  launchError,
  onRefresh,
  onInteract,
  onRecordManualPublish,
  onCloseSession,
  onDismiss,
}: BrowserSessionModalProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [interactionError, setInteractionError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [selectedAdId, setSelectedAdId] = useState<string>(initialAdId || ads[0]?.id || '');

  useEffect(() => {
    if (initialAdId) {
      setSelectedAdId(initialAdId);
      return;
    }
    const accountAd = account ? ads.find((a) => a.accountId === account.id) : undefined;
    if (accountAd) {
      setSelectedAdId(accountAd.id);
    } else if (ads[0]) {
      setSelectedAdId(ads[0].id);
    }
  }, [initialAdId, account, ads]);

  useEffect(() => {
    if (!session || session.sessionStatus !== 'Launching') return;
    const timer = window.setInterval(() => {
      void onRefresh(session).catch((err) => {
        setInteractionError(err instanceof Error ? err.message : 'Unable to refresh session.');
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session, onRefresh]);

  const handleRefresh = async () => {
    if (!session) return;
    setRefreshing(true);
    setInteractionError(null);
    try {
      await onRefresh(session);
    } catch (err) {
      setInteractionError(err instanceof Error ? err.message : 'Unable to refresh session.');
    } finally {
      setRefreshing(false);
    }
  };

  const sendAction = async (action: ModalBrowserInteraction) => {
    if (!session || !onInteract || interacting) return;
    setInteracting(true);
    setInteractionError(null);
    try {
      await onInteract(session, action);
    } catch (err) {
      setInteractionError(err instanceof Error ? err.message : 'Browser interaction failed.');
    } finally {
      setInteracting(false);
    }
  };

  const handleFillSelectedAd = async () => {
    if (!session || !onInteract) return;
    const ad = ads.find((a) => a.id === selectedAdId) ?? ads[0];
    if (!ad) return;
    await sendAction({
      type: 'fillAd',
      title: ad.title,
      description: ad.description,
      locationLabel: `${ad.usCity}, ${ad.usState}`,
    });
    if (onRecordManualPublish) {
      await onRecordManualPublish(
        ad,
        session.megaEmail,
        'Opened Post Ad workflow and populated draft in MegaPersonals isolated browser.',
      ).catch(() => undefined);
    }
  };

  const handleViewportClick = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!session || !onInteract || session.sessionStatus === 'Closed') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const viewportWidth = e.currentTarget.naturalWidth || 1280;
    const viewportHeight = e.currentTarget.naturalHeight || 760;
    const scale = Math.min(rect.width / viewportWidth, rect.height / viewportHeight);
    const renderedWidth = viewportWidth * scale;
    const renderedHeight = viewportHeight * scale;
    const offsetX = (rect.width - renderedWidth) / 2;
    const offsetY = (rect.height - renderedHeight) / 2;
    const imageX = e.clientX - rect.left - offsetX;
    const imageY = e.clientY - rect.top - offsetY;
    if (imageX < 0 || imageY < 0 || imageX > renderedWidth || imageY > renderedHeight) return;
    const x = Math.min(viewportWidth - 1, Math.max(0, Math.round(imageX / scale)));
    const y = Math.min(viewportHeight - 1, Math.max(0, Math.round(imageY / scale)));
    void sendAction({ type: 'click', x, y });
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput) return;
    const value = textInput;
    setTextInput('');
    void sendAction({ type: 'type', text: value });
  };

  const handleCopyEmail = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(session.megaEmail);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleTerminate = async () => {
    if (!session || closing) return;
    if (session.sessionStatus === 'Closed') {
      onDismiss();
      return;
    }
    setClosing(true);
    setInteractionError(null);
    try {
      await onCloseSession(session);
      onDismiss();
    } catch (err) {
      setInteractionError(err instanceof Error ? err.message : 'Unable to close browser session.');
    } finally {
      setClosing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="browser-modal-title"
        className="bg-white dark:bg-slate-900 rounded-xl max-w-[96vw] w-full border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[98vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0F1E36] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Globe className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 id="browser-modal-title" className="font-display font-bold text-sm truncate">
                Isolated Playwright Browser Session
              </h3>
              <p className="text-xs text-slate-300 truncate">
                {session
                  ? `${session.megaEmail} · Profile ${session.isolationProfile}`
                  : 'Initializing isolated Chromium context...'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss browser window"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
          {((launching && !session) || session?.sessionStatus === 'Launching') && (
            <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-8 h-8 text-blue-600 dark:text-blue-400 animate-spin" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {session
                  ? 'Isolated browser is open; connecting to MegaPersonals...'
                  : 'Launching isolated browser and connecting to MegaPersonals...'}
              </p>
            </div>
          )}

          {launchError && (
            <div className="p-4 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Browser Session Error</p>
                <p className="mt-0.5">{launchError}</p>
              </div>
            </div>
          )}

          {session && session.sessionStatus !== 'Launching' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                  <span className="text-slate-500 dark:text-slate-400 block">Session Status</span>
                  <span
                    className={`font-semibold mt-0.5 block ${
                      session.sessionStatus === 'Active'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : session.sessionStatus === 'Error'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {session.sessionStatus}
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                  <span className="text-slate-500 dark:text-slate-400 block">Portal / Login Status</span>
                  <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">
                    {session.loginStatus}
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                  <span className="text-slate-500 dark:text-slate-400 block">Target URL</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200 mt-0.5 block truncate">
                    {session.targetUrl}
                  </span>
                </div>
              </div>

              {session.loginStatus === 'Challenge Detected' ? (
                <div className="flex items-start gap-2.5 p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Security Check Detected</p>
                    <p className="mt-0.5">{session.statusMessage}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 p-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-900 dark:text-emerald-200">
                  <span className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">{session.statusMessage}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyEmail()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded-md font-medium hover:bg-emerald-100 dark:hover:bg-emerald-900/60 shrink-0"
                  >
                    {copiedEmail ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedEmail ? 'Copied' : 'Copy Email'}
                  </button>
                </div>
              )}

              {interactionError && (
                <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg text-xs text-rose-700 dark:text-rose-300">
                  {interactionError}
                </div>
              )}

              {onInteract && session.sessionStatus !== 'Closed' && (
                <div className="space-y-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <form onSubmit={handleSendText} className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                      <div className="relative flex-1">
                        <Keyboard className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={textInput}
                          onChange={(e) => setTextInput(e.target.value)}
                          placeholder="Click field in viewport, then type text or code here..."
                          className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={interacting || !textInput}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md"
                      >
                        Type
                      </button>
                    </form>

                    <button
                      type="button"
                      disabled={interacting}
                      onClick={() => void sendAction({ type: 'key', key: 'Enter' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      <CornerDownLeft className="w-3 h-3" />
                      Enter
                    </button>
                    <button
                      type="button"
                      disabled={interacting}
                      onClick={() => void sendAction({ type: 'key', key: 'Backspace' })}
                      className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      Backspace
                    </button>
                    <button
                      type="button"
                      disabled={interacting}
                      onClick={() => void sendAction({ type: 'scroll', deltaY: 320 })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      <ArrowDown className="w-3 h-3" />
                      Scroll
                    </button>
                    <button
                      type="button"
                      disabled={interacting}
                      onClick={() =>
                        void sendAction({
                          type: 'fillCredentials',
                          email: session.megaEmail,
                          megaPasswordEncrypted: account?.isDemo
                            ? undefined
                            : account?.megaPasswordEncrypted,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                    >
                      <KeyRound className="w-3 h-3" />
                      Fill Credentials
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={interacting}
                        onClick={() => void sendAction({ type: 'navigate', target: 'posts' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <FileText className="w-3 h-3" />
                        Account Posts
                      </button>
                      <button
                        type="button"
                        disabled={interacting}
                        onClick={() => void sendAction({ type: 'navigate', target: 'postAdd' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <Megaphone className="w-3 h-3" />
                        New Post Page
                      </button>
                    </div>

                    {ads.length > 0 && (() => {
                      const activeAd = ads.find((a) => a.id === selectedAdId) ?? ads[0];
                      return (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label="Select advertisement draft to post"
                            value={activeAd?.id ?? ''}
                            onChange={(e) => setSelectedAdId(e.target.value)}
                            className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md max-w-[210px]"
                          >
                            {ads.map((ad) => (
                              <option key={ad.id} value={ad.id}>
                                {ad.title} ({ad.usCity}, {ad.usState})
                              </option>
                            ))}
                          </select>
                          {activeAd && (
                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1">
                              {activeAd.category} · {activeAd.usCity}, {activeAd.usState}
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={interacting}
                            onClick={() => void handleFillSelectedAd()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md"
                          >
                            <Megaphone className="w-3 h-3" />
                            Fill Draft in Portal
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-950">
                <div className="px-3 py-1.5 bg-slate-200/80 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5 font-medium truncate">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    {session.pageTitle || 'Isolated Viewport Preview'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 shrink-0">
                    {interacting ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin text-blue-600 dark:text-blue-400" />
                        Updating...
                      </>
                    ) : (
                      <>
                        <MousePointerClick className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                        Click inside preview to interact
                      </>
                    )}
                  </span>
                </div>
                {session.screenshotBase64 ? (
                  <img
                    src={`data:image/png;base64,${session.screenshotBase64}`}
                    alt={`Isolated browser viewport for ${session.megaEmail}`}
                    onClick={handleViewportClick}
                    referrerPolicy="no-referrer"
                    className={`w-full max-h-[70vh] object-contain bg-white ${
                      onInteract && session.sessionStatus !== 'Closed' ? 'cursor-crosshair' : ''
                    }`}
                  />
                ) : (
                  <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    {session.statusMessage || 'Viewport preview unavailable for this page state.'}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Authenticated session state &amp; cookies are persisted strictly per account.
          </span>
          <div className="flex items-center gap-2">
            {session && session.sessionStatus !== 'Closed' && (
              <>
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleRefresh()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  Refresh Snapshot
                </button>
                <button
                  type="button"
                  disabled={closing}
                  onClick={() => void handleTerminate()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                >
                  <Power className="w-3.5 h-3.5" />
                  Close Session
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="px-3.5 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
