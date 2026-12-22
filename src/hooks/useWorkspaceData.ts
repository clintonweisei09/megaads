import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  authFetch,
  db,
  handleFirestoreError,
  logOut,
  OperationType,
  signInWithGoogle,
} from '../lib/firebase.ts';
import type {
  AdminSession,
  AccountConnection,
  ActivityLogRecord,
  AdvertisementRecord,
  ApiTokenRecord,
  ApplicationSettingsRecord,
  BrowserSessionRecord,
  ManagedAccount,
  PlatformType,
  PostingHistoryRecord,
  TokenType,
} from '../types.ts';
import {
  buildAutoQueuedAdDraft,
  buildDemoEmailAddress,
  deriveDefaultTokenBalance,
  getAccountTokenBalance,
} from '../utils/accountLogic.ts';
import {
  DEFAULT_SETTINGS,
  DEMO_ACCOUNTS,
  DEMO_ADS,
  DEMO_CONNECTIONS,
  DEMO_LOGS,
  DEMO_POSTING_HISTORY,
  DEMO_SESSIONS,
  DEMO_TOKENS,
} from '../utils/demoSeed.ts';
import type { BulkImportCandidate } from '../utils/bulkImport.ts';

const SEED_ACCOUNT_IDS = new Set(DEMO_ACCOUNTS.map((a) => a.id));
const SEED_AD_IDS = new Set(DEMO_ADS.map((a) => a.id));

const DEMO_STORAGE_KEY = 'mp_demo_workspace_v1';
const LOCAL_SECRETS_KEY = 'mp_local_secrets_v1';

interface DemoWorkspaceState {
  accounts: ManagedAccount[];
  connections: AccountConnection[];
  sessions: BrowserSessionRecord[];
  ads: AdvertisementRecord[];
  postingHistory: PostingHistoryRecord[];
  tokens: ApiTokenRecord[];
  logs: ActivityLogRecord[];
  settings: ApplicationSettingsRecord;
}

type LocalSecretMap = Record<string, { gmailPassword: string; megaPassword: string }>;

function loadLocalSecrets(): LocalSecretMap {
  try {
    const raw = localStorage.getItem(LOCAL_SECRETS_KEY);
    if (raw) {
      return JSON.parse(raw) as LocalSecretMap;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

function saveLocalSecrets(map: LocalSecretMap) {
  try {
    localStorage.setItem(LOCAL_SECRETS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

function setLocalAccountSecrets(accountId: string, gmailPassword: string, megaPassword: string) {
  const current = loadLocalSecrets();
  current[accountId] = { gmailPassword, megaPassword };
  saveLocalSecrets(current);
}

function getLocalAccountSecrets(account: ManagedAccount): {
  gmailPassword: string;
  megaPassword: string;
} {
  const stored = loadLocalSecrets()[account.id];
  if (stored) {
    return stored;
  }
  const extract = (enc: string, fallback: string) =>
    enc.startsWith('demo:masked:') ? enc.slice('demo:masked:'.length) : fallback;
  return {
    gmailPassword: extract(account.gmailPasswordEncrypted, 'Mp!DemoPass01'),
    megaPassword: extract(account.megaPasswordEncrypted, 'Mega!Demo01'),
  };
}

function makeUnlimitedTokenCode(): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `MP-UNL-${rand}-INF`;
}

function normalizeDemoAccount(acc: ManagedAccount): ManagedAccount {
  const normalizeDemoEmail = (email: string) => {
    const atIndex = email.lastIndexOf('@');
    const localPart = email.slice(0, atIndex);
    const domain = email.slice(atIndex + 1);
    if (!acc.isDemo || atIndex < 1 || domain.toLowerCase() !== 'gmail.com') {
      return email;
    }
    if (!localPart.toLowerCase().startsWith('demo.')) {
      return email;
    }
    return `${localPart.replace(/[.+]/g, '')}@example.com`;
  };
  const gmailAddress = normalizeDemoEmail(acc.gmailAddress);
  const megaEmail = normalizeDemoEmail(acc.megaEmail);
  const fallbackUser = (acc.megaEmail || acc.gmailAddress || 'operator').split('@')[0];
  return {
    ...acc,
    gmailAddress,
    megaEmail,
    username: acc.username || fallbackUser,
    generatedToken: acc.generatedToken || makeUnlimitedTokenCode(),
  };
}

function loadDemoWorkspace(): DemoWorkspaceState {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoWorkspaceState>;
      const savedAccounts = Array.isArray(parsed.accounts) ? parsed.accounts : DEMO_ACCOUNTS;
      const accounts = savedAccounts.map(normalizeDemoAccount);
      const workspace = {
        accounts,
        connections: Array.isArray(parsed.connections) ? parsed.connections : DEMO_CONNECTIONS,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : DEMO_SESSIONS,
        ads: Array.isArray(parsed.ads) ? parsed.ads : DEMO_ADS,
        postingHistory: Array.isArray(parsed.postingHistory)
          ? parsed.postingHistory
          : DEMO_POSTING_HISTORY,
        tokens: Array.isArray(parsed.tokens) ? parsed.tokens : DEMO_TOKENS,
        logs: Array.isArray(parsed.logs) ? parsed.logs : DEMO_LOGS,
        settings: parsed.settings ?? DEFAULT_SETTINGS,
      };
      if (
        accounts.some(
          (account, index) =>
            account.gmailAddress !== savedAccounts[index]?.gmailAddress ||
            account.megaEmail !== savedAccounts[index]?.megaEmail,
        )
      ) {
        saveDemoWorkspace(workspace);
      }
      return workspace;
    }
  } catch {
    // Fallback to clean seed
  }
  return {
    accounts: DEMO_ACCOUNTS,
    connections: DEMO_CONNECTIONS,
    sessions: DEMO_SESSIONS,
    ads: DEMO_ADS,
    postingHistory: DEMO_POSTING_HISTORY,
    tokens: DEMO_TOKENS,
    logs: DEMO_LOGS,
    settings: DEFAULT_SETTINGS,
  };
}

function saveDemoWorkspace(state: DemoWorkspaceState) {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) {
    return val.toMillis();
  }
  if (typeof val === 'number') {
    return val;
  }
  return Date.now();
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

function adminFetch(adminSession: AdminSession, input: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${adminSession.token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export function useWorkspaceData(adminSession: AdminSession | null = null) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [connections, setConnections] = useState<AccountConnection[]>([]);
  const [sessions, setSessions] = useState<BrowserSessionRecord[]>([]);
  const [ads, setAds] = useState<AdvertisementRecord[]>([]);
  const [postingHistory, setPostingHistory] = useState<PostingHistoryRecord[]>([]);
  const [tokens, setTokens] = useState<ApiTokenRecord[]>([]);
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [settings, setSettings] = useState<ApplicationSettingsRecord>(DEFAULT_SETTINGS);
  const [localPendingSync, setLocalPendingSync] = useState<{ accounts: number; ads: number }>({
    accounts: 0,
    ads: 0,
  });
  const [syncingLocal, setSyncingLocal] = useState(false);

  const refreshLocalPendingSync = useCallback(() => {
    const demo = loadDemoWorkspace();
    const customAccounts = demo.accounts.filter((a) => !SEED_ACCOUNT_IDS.has(a.id));
    const customAds = demo.ads.filter((a) => !SEED_AD_IDS.has(a.id));
    setLocalPendingSync({ accounts: customAccounts.length, ads: customAds.length });
  }, []);

  const persistDemo = useCallback((next: Partial<DemoWorkspaceState>) => {
    const current = loadDemoWorkspace();
    const merged: DemoWorkspaceState = {
      ...current,
      ...next,
    };
    saveDemoWorkspace(merged);
  }, []);

  const syncUserProfile = useCallback(async (u: User) => {
    const path = `users/${u.uid}`;
    try {
      const ref = doc(db, 'users', u.uid);
      const snap = await getDoc(ref);
      const displayName = (u.displayName || u.email?.split('@')[0] || 'Operator').slice(0, 120);
      const email = u.email || 'operator@example.com';
      if (!snap.exists()) {
        await setDoc(ref, {
          uid: u.uid,
          email,
          displayName,
          role: 'operator',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          email,
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }, []);

  const loadAuthenticatedWorkspace = useCallback(async (u: User) => {
    setLoading(true);
    setErrorBanner(null);
    try {
      await syncUserProfile(u);

      const loadCollection = async (colName: string) => {
        try {
          const q = query(
            collection(db, colName),
            where('ownerId', '==', u.uid),
            limit(100),
          );
          return await getDocs(q);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, colName);
        }
      };

      const [
        accSnap,
        connSnap,
        sessSnap,
        adSnap,
        postSnap,
        tokSnap,
        logSnap,
        settingsSnap,
      ] = await Promise.all([
        loadCollection('accounts'),
        loadCollection('account_connections'),
        loadCollection('browser_sessions'),
        loadCollection('advertisements'),
        loadCollection('posting_history'),
        loadCollection('api_tokens'),
        loadCollection('activity_logs'),
        getDoc(doc(db, 'application_settings', u.uid)).catch((err) =>
          handleFirestoreError(err, OperationType.GET, `application_settings/${u.uid}`),
        ),
      ]);

      const accRows: ManagedAccount[] = accSnap.docs
        .map((d) => {
          const data = d.data();
          const emailFallback = String(data.megaEmail ?? data.gmailAddress ?? 'operator').split('@')[0];
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            accountNumber: Number(data.accountNumber ?? 1),
            platform: (data.platform ?? 'MegaPersonals + Gmail') as PlatformType,
            username: String(data.username || emailFallback),
            gmailAddress: String(data.gmailAddress ?? ''),
            gmailPasswordEncrypted: String(data.gmailPasswordEncrypted ?? ''),
            megaEmail: String(data.megaEmail ?? ''),
            megaPasswordEncrypted: String(data.megaPasswordEncrypted ?? ''),
            associatedIp: String(data.associatedIp ?? ''),
            generatedToken: String(data.generatedToken || ''),
            tokenBalance:
              typeof data.tokenBalance === 'number' && Number.isFinite(data.tokenBalance)
                ? Math.max(0, Math.floor(data.tokenBalance))
                : deriveDefaultTokenBalance(d.id || String(data.megaEmail ?? '')),
            accountStatus: data.accountStatus ?? 'Pending',
            verificationStatus: data.verificationStatus ?? 'Pending Verification',
            isDemo: Boolean(data.isDemo),
            notes: String(data.notes ?? ''),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => a.accountNumber - b.accountNumber);

      setAccounts(accRows);

      setConnections(
        connSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            accountId: String(data.accountId),
            serviceName: data.serviceName,
            connectionStatus: data.connectionStatus,
            lastCheckedAtMs: toMillis(data.lastCheckedAt),
            createdAtMs: toMillis(data.createdAt),
          };
        }),
      );

      setSessions(
        sessSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              accountId: String(data.accountId),
              megaEmail: String(data.megaEmail),
              sessionStatus: data.sessionStatus,
              loginStatus: data.loginStatus,
              targetUrl: String(data.targetUrl),
              isolationProfile: String(data.isolationProfile),
              startedAtMs: toMillis(data.startedAt),
              updatedAtMs: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.startedAtMs - a.startedAtMs),
      );

      setAds(
        adSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              accountId: String(data.accountId ?? ''),
              title: String(data.title ?? ''),
              description: String(data.description ?? ''),
              category: String(data.category ?? 'General Services'),
              usState: String(data.usState ?? ''),
              usCity: String(data.usCity ?? ''),
              draftStatus: data.draftStatus ?? 'Draft',
              publishingStatus: data.publishingStatus ?? 'Not Published',
              isDemo: Boolean(data.isDemo),
              createdAtMs: toMillis(data.createdAt),
              updatedAtMs: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
      );

      setPostingHistory(
        postSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              advertisementId: String(data.advertisementId),
              adTitle: String(data.adTitle),
              accountEmail: String(data.accountEmail),
              locationLabel: String(data.locationLabel),
              method: data.method,
              outcome: data.outcome,
              notes: String(data.notes ?? ''),
              createdAtMs: toMillis(data.createdAt),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs),
      );

      setTokens(
        tokSnap.docs
          .map((d) => {
            const data = d.data();
            const avail = Number(data.availableQuota ?? 0);
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              tokenReference: String(data.tokenReference),
              tokenType: data.tokenType,
              usageCount: Number(data.usageCount ?? 0),
              availableQuota: avail,
              isUnlimited: Boolean(data.isUnlimited) || avail >= 999999999,
              expiresAt: String(data.expiresAt ?? ''),
              status: data.status,
              isDemo: Boolean(data.isDemo),
              createdAtMs: toMillis(data.createdAt),
              updatedAtMs: toMillis(data.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
      );

      setLogs(
        logSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              action: String(data.action),
              category: data.category,
              targetLabel: String(data.targetLabel ?? ''),
              status: data.status,
              details: String(data.details ?? ''),
              createdAtMs: toMillis(data.createdAt),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs),
      );

      if (settingsSnap.exists()) {
        const s = settingsSnap.data();
        setSettings({
          ownerId: u.uid,
          defaultPlatform: (s.defaultPlatform ?? 'MegaPersonals + Gmail') as PlatformType,
          browserTimeoutSec: Number(s.browserTimeoutSec ?? 25),
          pauseOnVerification: Boolean(s.pauseOnVerification ?? true),
          strictSessionIsolation: Boolean(s.strictSessionIsolation ?? true),
          maskPasswordsByDefault: Boolean(s.maskPasswordsByDefault ?? false),
          rowsPerPage: Number(s.rowsPerPage ?? 10),
          updatedAtMs: toMillis(s.updatedAt),
        });
      } else {
        setSettings({ ...DEFAULT_SETTINGS, ownerId: u.uid });
      }
    } catch (error) {
      setErrorBanner(
        error instanceof Error ? error.message : 'Unable to load Firestore workspace.',
      );
    } finally {
      setLoading(false);
    }
  }, [syncUserProfile]);

  const loadAdminWorkspace = useCallback(async (session: AdminSession) => {
    setLoading(true);
    setErrorBanner(null);
    setAccounts([]);
    setConnections([]);
    setSessions([]);
    setAds([]);
    setPostingHistory([]);
    setTokens([]);
    setLogs([]);
    setSettings({ ...DEFAULT_SETTINGS, maskPasswordsByDefault: true });
    try {
      const res = await adminFetch(session, '/api/admin/accounts');
      const data = (await res.json()) as {
        accounts?: ManagedAccount[];
        ads?: AdvertisementRecord[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.accounts)) {
        throw new Error(data.error || 'Unable to load saved accounts.');
      }
      setAccounts(data.accounts);
      setAds(Array.isArray(data.ads) ? data.ads : []);
      setLocalPendingSync({ accounts: 0, ads: 0 });
    } catch (error) {
      setErrorBanner(error instanceof Error ? error.message : 'Unable to load saved accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setAuthReady(true);
      if (adminSession) {
        setUser(null);
        void loadAdminWorkspace(adminSession);
      } else if (currentUser) {
        setUser(currentUser);
        refreshLocalPendingSync();
        void loadAuthenticatedWorkspace(currentUser);
      } else {
        setUser(null);
        setLocalPendingSync({ accounts: 0, ads: 0 });
        const demo = loadDemoWorkspace();
        setAccounts(demo.accounts);
        setConnections(demo.connections);
        setSessions(demo.sessions);
        setAds(demo.ads);
        setPostingHistory(demo.postingHistory);
        setTokens(demo.tokens);
        setLogs(demo.logs);
        setSettings(demo.settings);
        setLoading(false);
      }
    });
    return unsubscribe;
  }, [adminSession, loadAdminWorkspace, loadAuthenticatedWorkspace, refreshLocalPendingSync]);

  const appendLog = useCallback(
    async (entry: Omit<ActivityLogRecord, 'id' | 'ownerId' | 'createdAtMs'>) => {
      const logId = makeDocId('log');
      const now = Date.now();
      if (user) {
        try {
          await setDoc(doc(db, 'activity_logs', logId), {
            ownerId: user.uid,
            action: entry.action.slice(0, 120),
            category: entry.category,
            targetLabel: entry.targetLabel.slice(0, 180),
            status: entry.status,
            details: entry.details.slice(0, 500),
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `activity_logs/${logId}`);
        }
      }
      const nextLog: ActivityLogRecord = {
        id: logId,
        ownerId: user?.uid ?? 'demo-operator',
        ...entry,
        createdAtMs: now,
      };
      setLogs((prev) => {
        const next = [nextLog, ...prev];
        if (!user) persistDemo({ logs: next });
        return next;
      });
    },
    [user, persistDemo],
  );

  const refreshWorkspace = useCallback(async () => {
    if (adminSession) {
      await loadAdminWorkspace(adminSession);
    } else if (user) {
      await loadAuthenticatedWorkspace(user);
    } else {
      const demo = loadDemoWorkspace();
      setAccounts(demo.accounts);
      setConnections(demo.connections);
      setSessions(demo.sessions);
      setAds(demo.ads);
      setPostingHistory(demo.postingHistory);
      setTokens(demo.tokens);
      setLogs(demo.logs);
      setSettings(demo.settings);
    }
  }, [adminSession, user, loadAdminWorkspace, loadAuthenticatedWorkspace]);

  const loadDemoRecordsToCloud = useCallback(async () => {
    if (!user) return;
    setErrorBanner(null);
    const maxNum = accounts.reduce((m, a) => Math.max(m, a.accountNumber), 0);
    for (let i = 0; i < 3; i += 1) {
      const sample = DEMO_ACCOUNTS[i];
      const accId = makeDocId(`demo_acc_${i + 1}`);
      const payload = {
        ownerId: user.uid,
        accountNumber: maxNum + i + 1,
        platform: sample.platform,
        username: sample.username,
        gmailAddress: sample.gmailAddress,
        gmailPasswordEncrypted: sample.gmailPasswordEncrypted,
        megaEmail: sample.megaEmail,
        megaPasswordEncrypted: sample.megaPasswordEncrypted,
        associatedIp: sample.associatedIp,
        generatedToken: sample.generatedToken,
        tokenBalance: getAccountTokenBalance(sample),
        accountStatus: sample.accountStatus,
        verificationStatus: sample.verificationStatus,
        isDemo: true,
        notes: sample.notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'accounts', accId), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `accounts/${accId}`);
      }
    }
    await appendLog({
      action: 'Loaded DEMO sample records into workspace',
      category: 'Provisioning',
      targetLabel: '3 DEMO Accounts',
      status: 'Info',
      details: 'Clearly labelled DEMO accounts added for evaluation.',
    });
    await loadAuthenticatedWorkspace(user);
  }, [user, accounts, appendLog, loadAuthenticatedWorkspace]);

  const provisionAccounts = useCallback(
    async (input: {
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
    }) => {
      setErrorBanner(null);
      const shouldAutoQueue = input.autoQueueAd !== false;
      const isGeneratedDemoRecord = Boolean(
        user &&
          input.oneClick &&
          !input.gmailAddress?.trim() &&
          !input.megaEmail?.trim(),
      );
      const maxNum = accounts.reduce((m, a) => Math.max(m, a.accountNumber), 0);

      if (adminSession) {
        if (adminSession.role !== 'super_admin') {
          throw new Error('Client viewer accounts are read-only.');
        }
        setErrorBanner(null);
        const res = await adminFetch(adminSession, '/api/provision/prepare', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        const data = (await res.json()) as {
          error?: string;
          items?: Array<{
            id: string;
            accountNumber: number;
            username: string;
            gmailAddress: string;
            gmailPasswordEncrypted: string;
            megaEmail: string;
            megaPasswordEncrypted: string;
            associatedIp: string;
            generatedToken: string;
            accountStatus: ManagedAccount['accountStatus'];
            verificationStatus: ManagedAccount['verificationStatus'];
            serviceMessage: string;
          }>;
        };
        if (!res.ok || !Array.isArray(data.items)) {
          throw new Error(data.error || 'Account save failed.');
        }
        const created = data.items.map((item) => ({
          id: item.id,
          ownerId: `super-admin:${adminSession.username.toLowerCase()}`,
          accountNumber: item.accountNumber,
          platform: input.platform,
          username: item.username,
          gmailAddress: item.gmailAddress,
          gmailPasswordEncrypted: item.gmailPasswordEncrypted,
          megaEmail: item.megaEmail,
          megaPasswordEncrypted: item.megaPasswordEncrypted,
          associatedIp: item.associatedIp,
          generatedToken: item.generatedToken,
          tokenBalance: 999999999,
          accountStatus: item.accountStatus,
          verificationStatus: item.verificationStatus,
          isDemo: false,
          notes: item.serviceMessage,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        }));
        await loadAdminWorkspace(adminSession);
        return created;
      }

      if (user) {
        const res = await authFetch('/api/provision/prepare', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        const data = (await res.json()) as {
          error?: string;
          items?: Array<{
            username: string;
            gmailAddress: string;
            gmailPasswordEncrypted: string;
            megaEmail: string;
            megaPasswordEncrypted: string;
            associatedIp: string;
            generatedToken: string;
            accountStatus: ManagedAccount['accountStatus'];
            verificationStatus: ManagedAccount['verificationStatus'];
            connectionStatus: AccountConnection['connectionStatus'];
            serviceMessage: string;
          }>;
        };
        if (!res.ok || !data.items) {
          throw new Error(data.error || 'Provisioning request failed.');
        }

        const created: ManagedAccount[] = [];
        for (let i = 0; i < data.items.length; i += 1) {
          const item = data.items[i];
          const accId = makeDocId('acc');
          try {
            const initialBalance = deriveDefaultTokenBalance(accId);
            await setDoc(doc(db, 'accounts', accId), {
              ownerId: user.uid,
              accountNumber: maxNum + i + 1,
              platform: input.platform,
              username: item.username.slice(0, 120),
              gmailAddress: item.gmailAddress.slice(0, 254),
              gmailPasswordEncrypted: item.gmailPasswordEncrypted,
              megaEmail: item.megaEmail.slice(0, 254),
              megaPasswordEncrypted: item.megaPasswordEncrypted,
              associatedIp: (item.associatedIp.length >= 7 ? item.associatedIp : '198.51.100.10').slice(0, 64),
              generatedToken: item.generatedToken.slice(0, 120),
              tokenBalance: initialBalance,
              accountStatus: item.accountStatus,
              verificationStatus: item.verificationStatus,
              isDemo: isGeneratedDemoRecord,
              notes: item.serviceMessage.slice(0, 500),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            const connId = makeDocId('conn');
            await setDoc(doc(db, 'account_connections', connId), {
              ownerId: user.uid,
              accountId: accId,
              serviceName:
                input.platform === 'MegaPersonals Only' ? 'MegaPersonals Portal' : 'Gmail OAuth',
              connectionStatus: item.connectionStatus,
              lastCheckedAt: serverTimestamp(),
              createdAt: serverTimestamp(),
            });

            const tokId = makeDocId('tok');
            await setDoc(doc(db, 'api_tokens', tokId), {
              ownerId: user.uid,
              tokenReference: item.generatedToken.slice(0, 100),
              tokenType: 'MegaPersonals Partner API',
              usageCount: 0,
              availableQuota: 999999999,
              expiresAt: 'Never',
              status: 'Active',
              isDemo: isGeneratedDemoRecord,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            if (shouldAutoQueue) {
              const adDraft = buildAutoQueuedAdDraft({
                accountId: accId,
                username: item.username,
                accountIndex: maxNum + i,
                category: input.adCategory,
                usState: input.adState,
                usCity: input.adCity,
              });
              const adId = makeDocId('ad');
              await setDoc(doc(db, 'advertisements', adId), {
                ownerId: user.uid,
                ...adDraft,
                isDemo: false,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              await setDoc(doc(db, 'posting_history', makeDocId('post')), {
                ownerId: user.uid,
                advertisementId: adId,
                adTitle: adDraft.title,
                accountEmail: item.megaEmail.slice(0, 254),
                locationLabel: `${adDraft.usCity}, ${adDraft.usState}`.slice(0, 140),
                method: 'Manual Publish Workflow',
                outcome: 'Awaiting Manual Verification',
                notes: 'Auto-queued when account was created. Open Browser to review and submit in MegaPersonals.',
                createdAt: serverTimestamp(),
              });
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `accounts/${accId}`);
          }

          created.push({
            id: accId,
            ownerId: user.uid,
            accountNumber: maxNum + i + 1,
            platform: input.platform,
            username: item.username,
            gmailAddress: item.gmailAddress,
            gmailPasswordEncrypted: item.gmailPasswordEncrypted,
            megaEmail: item.megaEmail,
            megaPasswordEncrypted: item.megaPasswordEncrypted,
            associatedIp: item.associatedIp,
            generatedToken: item.generatedToken,
            tokenBalance: deriveDefaultTokenBalance(accId),
            accountStatus: item.accountStatus,
            verificationStatus: item.verificationStatus,
            isDemo: false,
            notes: item.serviceMessage,
            createdAtMs: Date.now(),
            updatedAtMs: Date.now(),
          });
        }

        await appendLog({
          action: shouldAutoQueue
            ? `Prepared ${created.length} account(s) & auto-queued ${created.length} ad(s)`
            : `Prepared ${created.length} account(s) with unlimited tokens`,
          category: 'Provisioning',
          targetLabel: created[0]?.megaEmail ?? 'Workspace Account',
          status: input.markVerified ? 'Success' : 'Info',
          details: `Username: ${created[0]?.username} · Token: ${created[0]?.generatedToken} (Unlimited)${
            shouldAutoQueue ? ` · Queued ${input.adCategory || 'Women Seeking Men'} draft` : ''
          }`,
        });
        await loadAuthenticatedWorkspace(user);
        return created;
      }

      // Local workspace mode (when not signed into Firebase yet)
      const createdDemo: ManagedAccount[] = [];
      const createdTokens: ApiTokenRecord[] = [];
      const createdAds: AdvertisementRecord[] = [];
      const createdHistory: PostingHistoryRecord[] = [];
      const suppliedGmail = input.gmailAddress?.trim() || '';
      const suppliedMega = input.megaEmail?.trim() || '';
      const generatedDemoEmail = !suppliedGmail && !suppliedMega;
      const baseGmail = suppliedGmail || suppliedMega || 'demooperator@example.com';
      const baseMega = suppliedMega || baseGmail;
      const baseUsername =
        input.username?.trim() || baseMega.split('@')[0].slice(0, 32);
      const ipAddr = (input.associatedIp?.trim() || '198.51.100.10').slice(0, 64);
      const tag = Math.floor(100 + Math.random() * 900);
      const isVerifiedExisting = Boolean(input.markVerified);
      const now = Date.now();

      for (let i = 0; i < input.quantity; i += 1) {
        const suffix = input.oneClick || input.quantity > 1 ? `mp${tag}${i + 1}` : '';
        const [gL, gD] = baseGmail.split('@');
        const [mL, mD] = baseMega.split('@');
        const accId = makeDocId('demo_acc');
        const resolvedUsername = input.quantity > 1 ? `${baseUsername}_${i + 1}` : baseUsername;
        const generatedEmail = buildDemoEmailAddress(tag, i + 1);
        const resolvedGmail = generatedDemoEmail
          ? generatedEmail
          : suffix
            ? `${gL.split('+')[0]}+${suffix}@${gD}`
            : baseGmail;
        const resolvedMega = generatedDemoEmail
          ? generatedEmail
          : suffix
            ? `${mL.split('+')[0]}+${suffix}@${mD}`
            : baseMega;
        const gPw = input.gmailPassword || `DemoPass#${tag}${i + 1}`;
        const mPw = input.megaPassword || `MegaDemo#${tag}${i + 1}`;
        const tokenCode =
          input.authorizedTokenRef?.trim() && input.quantity === 1
            ? input.authorizedTokenRef.trim()
            : makeUnlimitedTokenCode();

        setLocalAccountSecrets(accId, gPw, mPw);

        createdDemo.push({
          id: accId,
          ownerId: 'demo-operator',
          accountNumber: maxNum + i + 1,
          platform: input.platform,
          username: resolvedUsername,
          gmailAddress: resolvedGmail,
          gmailPasswordEncrypted: `demo:masked:${gPw}`,
          megaEmail: resolvedMega,
          megaPasswordEncrypted: `demo:masked:${mPw}`,
          associatedIp: ipAddr,
          generatedToken: tokenCode,
          tokenBalance: deriveDefaultTokenBalance(accId),
          accountStatus: isVerifiedExisting ? 'Active' : 'Pending',
          verificationStatus: isVerifiedExisting ? 'Verified' : 'Pending Verification',
          isDemo: true,
          notes: isVerifiedExisting
            ? 'Imported existing verified MegaPersonals account with unlimited token.'
            : 'Workspace record — prepared with unlimited token for isolated browser access.',
          createdAtMs: now + i,
          updatedAtMs: now + i,
        });

        createdTokens.push({
          id: makeDocId('demo_tok'),
          ownerId: 'demo-operator',
          tokenReference: tokenCode,
          tokenType: 'MegaPersonals Partner API',
          usageCount: 0,
          availableQuota: 999999999,
          isUnlimited: true,
          expiresAt: 'Never',
          status: 'Active',
          isDemo: true,
          createdAtMs: now + i,
          updatedAtMs: now + i,
        });

        if (shouldAutoQueue) {
          const adDraft = buildAutoQueuedAdDraft({
            accountId: accId,
            username: resolvedUsername,
            accountIndex: maxNum + i,
            category: input.adCategory,
            usState: input.adState,
            usCity: input.adCity,
          });
          const adId = makeDocId('demo_ad');
          createdAds.push({
            id: adId,
            ownerId: 'demo-operator',
            ...adDraft,
            isDemo: true,
            createdAtMs: now + i,
            updatedAtMs: now + i,
          });
          createdHistory.push({
            id: makeDocId('demo_post'),
            ownerId: 'demo-operator',
            advertisementId: adId,
            adTitle: adDraft.title,
            accountEmail: resolvedMega,
            locationLabel: `${adDraft.usCity}, ${adDraft.usState}`,
            method: 'Manual Publish Workflow',
            outcome: 'Awaiting Manual Verification',
            notes: 'Auto-queued when account was created. Open Browser to review and submit in MegaPersonals.',
            createdAtMs: now + i,
          });
        }
      }
      const nextAccounts = [...accounts, ...createdDemo];
      const nextTokens = [...createdTokens, ...tokens];
      const nextAds = [...createdAds, ...ads];
      const nextHistory = [...createdHistory, ...postingHistory];
      setAccounts(nextAccounts);
      setTokens(nextTokens);
      setAds(nextAds);
      setPostingHistory(nextHistory);
      persistDemo({
        accounts: nextAccounts,
        tokens: nextTokens,
        ads: nextAds,
        postingHistory: nextHistory,
      });

      await appendLog({
        action: shouldAutoQueue
          ? `Prepared ${createdDemo.length} account(s) & auto-queued ${createdAds.length} ad(s)`
          : `Prepared ${createdDemo.length} account(s) with unlimited tokens`,
        category: 'Provisioning',
        targetLabel: createdDemo[0]?.megaEmail ?? baseMega,
        status: isVerifiedExisting ? 'Success' : 'Info',
        details: `Username: ${createdDemo[0]?.username} · Token: ${createdDemo[0]?.generatedToken} (Unlimited)${
          createdAds[0] ? ` · Ad: ${createdAds[0].usCity}, ${createdAds[0].usState}` : ''
        }`,
      });
      return createdDemo;
    },
    [adminSession, user, accounts, tokens, ads, postingHistory, appendLog, loadAdminWorkspace, loadAuthenticatedWorkspace, persistDemo],
  );

  const revealPasswords = useCallback(
    async (account: ManagedAccount): Promise<{ gmailPassword: string; megaPassword: string }> => {
      if (adminSession) {
        const res = await adminFetch(
          adminSession,
          `/api/admin/accounts/${encodeURIComponent(account.id)}/credentials`,
          { method: 'POST' },
        );
        const data = (await res.json()) as {
          gmailPassword?: string;
          megaPassword?: string;
          error?: string;
        };
        if (!res.ok || typeof data.gmailPassword !== 'string' || typeof data.megaPassword !== 'string') {
          throw new Error(data.error || 'Unable to reveal account credentials.');
        }
        return { gmailPassword: data.gmailPassword, megaPassword: data.megaPassword };
      }
      if (account.isDemo || !user) {
        return getLocalAccountSecrets(account);
      }

      const res = await authFetch('/api/crypto/decrypt', {
        method: 'POST',
        body: JSON.stringify({
          gmailPasswordEncrypted: account.gmailPasswordEncrypted,
          megaPasswordEncrypted: account.megaPasswordEncrypted,
        }),
      });
      const data = (await res.json()) as {
        gmailPassword?: string;
        megaPassword?: string;
        error?: string;
      };
      if (!res.ok || !data.gmailPassword || !data.megaPassword) {
        throw new Error(data.error || 'Unable to decrypt credentials.');
      }
      return {
        gmailPassword: data.gmailPassword,
        megaPassword: data.megaPassword,
      };
    },
    [adminSession, user],
  );

  const updateAccountRecord = useCallback(
    async (
      account: ManagedAccount,
      updates: {
        platform: PlatformType;
        username: string;
        gmailAddress: string;
        megaEmail: string;
        associatedIp: string;
        generatedToken: string;
        tokenBalance?: number;
        accountStatus: ManagedAccount['accountStatus'];
        verificationStatus: ManagedAccount['verificationStatus'];
        notes: string;
        newGmailPassword?: string;
        newMegaPassword?: string;
      },
    ) => {
      let gmailPasswordEncrypted = account.gmailPasswordEncrypted;
      let megaPasswordEncrypted = account.megaPasswordEncrypted;

      if (user && (updates.newGmailPassword || updates.newMegaPassword)) {
        const res = await authFetch('/api/crypto/encrypt', {
          method: 'POST',
          body: JSON.stringify({
            ...(updates.newGmailPassword ? { gmailPassword: updates.newGmailPassword } : {}),
            ...(updates.newMegaPassword ? { megaPassword: updates.newMegaPassword } : {}),
          }),
        });
        const enc = (await res.json()) as {
          gmailPasswordEncrypted?: string;
          megaPasswordEncrypted?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(enc.error || 'Failed to encrypt updated password.');
        }
        if (enc.gmailPasswordEncrypted) {
          gmailPasswordEncrypted = enc.gmailPasswordEncrypted;
        }
        if (enc.megaPasswordEncrypted) {
          megaPasswordEncrypted = enc.megaPasswordEncrypted;
        }
      }

      const nextTokenBalance =
        typeof updates.tokenBalance === 'number' && Number.isFinite(updates.tokenBalance)
          ? Math.min(1000000, Math.max(0, Math.floor(updates.tokenBalance)))
          : getAccountTokenBalance(account);

      if (adminSession) {
        if (adminSession.role !== 'super_admin') {
          throw new Error('Client viewer accounts are read-only.');
        }
        const res = await adminFetch(
          adminSession,
          `/api/admin/accounts/${encodeURIComponent(account.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              ...updates,
              tokenBalance: nextTokenBalance,
            }),
          },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to update saved account.');
        await loadAdminWorkspace(adminSession);
      } else if (user) {
        const path = `accounts/${account.id}`;
        try {
          await updateDoc(doc(db, 'accounts', account.id), {
            platform: updates.platform,
            username: updates.username.trim().slice(0, 120),
            gmailAddress: updates.gmailAddress.trim().slice(0, 254),
            gmailPasswordEncrypted,
            megaEmail: updates.megaEmail.trim().slice(0, 254),
            megaPasswordEncrypted,
            associatedIp: updates.associatedIp.trim().slice(0, 64),
            generatedToken: updates.generatedToken.trim().slice(0, 120),
            tokenBalance: nextTokenBalance,
            accountStatus: updates.accountStatus,
            verificationStatus: updates.verificationStatus,
            notes: updates.notes.slice(0, 500),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
        await loadAuthenticatedWorkspace(user);
      } else {
        if (updates.newGmailPassword || updates.newMegaPassword) {
          const existing = getLocalAccountSecrets(account);
          const nextG = updates.newGmailPassword || existing.gmailPassword;
          const nextM = updates.newMegaPassword || existing.megaPassword;
          setLocalAccountSecrets(account.id, nextG, nextM);
          gmailPasswordEncrypted = `demo:masked:${nextG}`;
          megaPasswordEncrypted = `demo:masked:${nextM}`;
        }
        setAccounts((prev) => {
          const next = prev.map((a) =>
            a.id === account.id
              ? {
                  ...a,
                  platform: updates.platform,
                  username: updates.username.trim(),
                  gmailAddress: updates.gmailAddress,
                  gmailPasswordEncrypted,
                  megaEmail: updates.megaEmail,
                  megaPasswordEncrypted,
                  associatedIp: updates.associatedIp,
                  generatedToken: updates.generatedToken.trim(),
                  tokenBalance: nextTokenBalance,
                  accountStatus: updates.accountStatus,
                  verificationStatus: updates.verificationStatus,
                  notes: updates.notes,
                  updatedAtMs: Date.now(),
                }
              : a,
          );
          persistDemo({ accounts: next });
          return next;
        });
      }

      await appendLog({
        action: 'Updated account record',
        category: 'Provisioning',
        targetLabel: updates.megaEmail,
        status: 'Success',
        details: `Status: ${updates.accountStatus} · Verification: ${updates.verificationStatus}`,
      });
    },
    [adminSession, user, appendLog, loadAdminWorkspace, loadAuthenticatedWorkspace, persistDemo],
  );

  const adjustAccountTokens = useCallback(
    async (account: ManagedAccount, delta: number) => {
      const current = getAccountTokenBalance(account);
      const nextBalance = Math.min(1000000, Math.max(0, Math.floor(current + delta)));
      if (adminSession) {
        if (adminSession.role !== 'super_admin') {
          throw new Error('Client viewer accounts are read-only.');
        }
        const res = await adminFetch(
          adminSession,
          `/api/admin/accounts/${encodeURIComponent(account.id)}`,
          { method: 'PATCH', body: JSON.stringify({ tokenBalance: nextBalance }) },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to update saved account.');
        await loadAdminWorkspace(adminSession);
      } else if (user) {
        const path = `accounts/${account.id}`;
        try {
          await updateDoc(doc(db, 'accounts', account.id), {
            tokenBalance: nextBalance,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
      if (!adminSession) {
        setAccounts((prev) => {
          const next = prev.map((a) =>
            a.id === account.id ? { ...a, tokenBalance: nextBalance, updatedAtMs: Date.now() } : a,
          );
          if (!user) persistDemo({ accounts: next });
          return next;
        });
      }
    },
    [adminSession, user, loadAdminWorkspace, persistDemo],
  );

  const deleteAccountRecord = useCallback(
    async (account: ManagedAccount) => {
      if (adminSession) {
        if (adminSession.role !== 'super_admin') {
          throw new Error('Client viewer accounts are read-only.');
        }
        const res = await adminFetch(
          adminSession,
          `/api/admin/accounts/${encodeURIComponent(account.id)}`,
          { method: 'DELETE' },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to delete saved account.');
        await loadAdminWorkspace(adminSession);
      } else if (user) {
        const path = `accounts/${account.id}`;
        try {
          await deleteDoc(doc(db, 'accounts', account.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
        setAccounts((prev) => prev.filter((a) => a.id !== account.id));
      } else {
        setAccounts((prev) => {
          const next = prev.filter((a) => a.id !== account.id);
          persistDemo({ accounts: next });
          return next;
        });
      }
      await appendLog({
        action: 'Deleted account record',
        category: 'Provisioning',
        targetLabel: account.megaEmail,
        status: 'Warning',
        details: `Removed account #${account.accountNumber} after confirmation.`,
      });
    },
    [adminSession, user, appendLog, loadAdminWorkspace, persistDemo],
  );

  const openBrowserForAccount = useCallback(
    async (account: ManagedAccount): Promise<BrowserSessionRecord> => {
      const authenticated = Boolean(user || adminSession);
      const endpoint = authenticated ? '/api/browser/open' : '/api/demo/browser-open';
      const localSecrets = !authenticated ? getLocalAccountSecrets(account) : null;
      const payload = {
        accountId: authenticated
          ? account.id
          : account.id.startsWith('demo-')
            ? account.id
            : `demo-${account.id}`,
        megaEmail: account.megaEmail,
        megaPasswordEncrypted: user ? account.megaPasswordEncrypted : undefined,
        megaPassword: !authenticated ? localSecrets?.megaPassword : undefined,
        timeoutSec: settings.browserTimeoutSec,
      };
      const res = adminSession
        ? await adminFetch(adminSession, endpoint, {
            method: 'POST',
            body: JSON.stringify(payload),
          })
        : user
          ? await authFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) })
          : await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      const data = (await res.json()) as {
        error?: string;
        session?: {
          sessionId: string;
          ownerId: string;
          accountId: string;
          megaEmail: string;
          isolationProfile: string;
          targetUrl: string;
          sessionStatus: BrowserSessionRecord['sessionStatus'];
          loginStatus: BrowserSessionRecord['loginStatus'];
          pageTitle: string;
          statusMessage: string;
          screenshotBase64: string | null;
          startedAtMs: number;
          updatedAtMs: number;
        };
      };

      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Unable to launch isolated browser session.');
      }

      const s = data.session;
      const sessionDocId = s.sessionId;
      if (user) {
        try {
          const safeTargetUrl = (s.targetUrl || 'https://megapersonals.eu/').slice(0, 512);
          await setDoc(doc(db, 'browser_sessions', sessionDocId), {
            ownerId: user.uid,
            accountId: account.id,
            megaEmail: account.megaEmail.slice(0, 254),
            sessionStatus: s.sessionStatus,
            loginStatus: s.loginStatus,
            targetUrl: safeTargetUrl,
            isolationProfile: (s.isolationProfile || sessionDocId).slice(0, 128),
            startedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `browser_sessions/${sessionDocId}`);
        }
      }

      const fullSession: BrowserSessionRecord = {
        id: sessionDocId,
        ownerId: s.ownerId,
        accountId: account.id,
        megaEmail: account.megaEmail,
        sessionStatus: s.sessionStatus,
        loginStatus: s.loginStatus,
        targetUrl: s.targetUrl,
        isolationProfile: s.isolationProfile,
        startedAtMs: s.startedAtMs,
        updatedAtMs: s.updatedAtMs,
        screenshotBase64: s.screenshotBase64 ?? undefined,
        pageTitle: s.pageTitle,
        statusMessage: s.statusMessage,
      };

      setSessions((prev) => {
        const next = [fullSession, ...prev];
        if (!user && !adminSession) persistDemo({ sessions: next });
        return next;
      });

      await appendLog({
        action: 'Opened isolated Playwright browser session',
        category: 'Browser Session',
        targetLabel: account.megaEmail,
        status: s.sessionStatus.includes('Paused') ? 'Paused' : 'Success',
        details: `${s.isolationProfile} · ${s.loginStatus}`,
      });

      return fullSession;
    },
    [adminSession, user, settings.browserTimeoutSec, appendLog, persistDemo],
  );

  const refreshBrowserSession = useCallback(
    async (session: BrowserSessionRecord): Promise<BrowserSessionRecord> => {
      const authenticated = Boolean(user || adminSession);
      const endpoint = authenticated
        ? `/api/browser/session/${encodeURIComponent(session.id)}`
        : `/api/demo/browser-session/${encodeURIComponent(session.id)}`;
      const res = adminSession
        ? await adminFetch(adminSession, endpoint)
        : user
          ? await authFetch(endpoint)
          : await fetch(endpoint);
      const data = (await res.json()) as {
        error?: string;
        session?: {
          sessionStatus: BrowserSessionRecord['sessionStatus'];
          loginStatus: BrowserSessionRecord['loginStatus'];
          targetUrl: string;
          pageTitle: string;
          statusMessage: string;
          screenshotBase64: string | null;
          updatedAtMs: number;
        };
      };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Unable to refresh browser session.');
      }
      const updated: BrowserSessionRecord = {
        ...session,
        sessionStatus: data.session.sessionStatus,
        loginStatus: data.session.loginStatus,
        targetUrl: data.session.targetUrl,
        pageTitle: data.session.pageTitle,
        statusMessage: data.session.statusMessage,
        screenshotBase64: data.session.screenshotBase64 ?? session.screenshotBase64,
        updatedAtMs: data.session.updatedAtMs,
      };
      if (user && updated.sessionStatus !== 'Launching') {
        try {
          await setDoc(
            doc(db, 'browser_sessions', session.id),
            {
              ownerId: user.uid,
              accountId: session.accountId,
              megaEmail: session.megaEmail,
              sessionStatus: updated.sessionStatus,
              loginStatus: updated.loginStatus,
              targetUrl: updated.targetUrl.slice(0, 512),
              isolationProfile: session.isolationProfile,
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
        } catch (err) {
          console.error('Unable to sync browser session status:', err);
          setErrorBanner('Browser session is open, but its status could not be synchronized.');
        }
      }
      if (updated.sessionStatus === 'Launching') return updated;
      setSessions((prev) => {
        const next = prev.map((item) => (item.id === session.id ? updated : item));
        if (!user && !adminSession) persistDemo({ sessions: next });
        return next;
      });
      return updated;
    },
    [adminSession, user, persistDemo],
  );

  const interactBrowserSession = useCallback(
    async (
      session: BrowserSessionRecord,
      action:
        | { type: 'click'; x: number; y: number }
        | { type: 'type'; text: string; submit?: boolean }
        | { type: 'key'; key: 'Enter' | 'Tab' | 'Backspace' | 'Escape' | 'ArrowDown' | 'ArrowUp' }
        | { type: 'scroll'; deltaY: number }
        | { type: 'navigate'; target: 'login' | 'home' | 'posts' | 'postAdd' | 'back' }
        | { type: 'fillCredentials'; email: string; megaPasswordEncrypted?: string; password?: string }
        | { type: 'fillAd'; title: string; description: string; locationLabel?: string },
    ): Promise<BrowserSessionRecord> => {
      const authenticated = Boolean(user || adminSession);
      const endpoint = authenticated
        ? `/api/browser/interact/${encodeURIComponent(session.id)}`
        : `/api/demo/browser-interact/${encodeURIComponent(session.id)}`;

      let outgoingAction = action;
      if (!authenticated && action.type === 'fillCredentials' && !action.password) {
        const matched = accounts.find((a) => a.id === session.accountId || a.megaEmail === action.email);
        if (matched) {
          outgoingAction = { ...action, password: getLocalAccountSecrets(matched).megaPassword };
        }
      }

      const res = adminSession
        ? await adminFetch(adminSession, endpoint, {
            method: 'POST',
            body: JSON.stringify(outgoingAction),
          })
        : user
          ? await authFetch(endpoint, { method: 'POST', body: JSON.stringify(outgoingAction) })
          : await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(outgoingAction),
          });
      const data = (await res.json()) as {
        error?: string;
        session?: {
          sessionStatus: BrowserSessionRecord['sessionStatus'];
          loginStatus: BrowserSessionRecord['loginStatus'];
          targetUrl: string;
          pageTitle: string;
          statusMessage: string;
          screenshotBase64: string | null;
          updatedAtMs: number;
        };
      };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Unable to interact with browser session.');
      }
      const updated: BrowserSessionRecord = {
        ...session,
        sessionStatus: data.session.sessionStatus,
        loginStatus: data.session.loginStatus,
        targetUrl: data.session.targetUrl,
        pageTitle: data.session.pageTitle,
        statusMessage: data.session.statusMessage,
        screenshotBase64: data.session.screenshotBase64 ?? session.screenshotBase64,
        updatedAtMs: data.session.updatedAtMs,
      };
      setSessions((prev) => {
        const next = prev.map((item) => (item.id === session.id ? updated : item));
        if (!user && !adminSession) persistDemo({ sessions: next });
        return next;
      });
      return updated;
    },
    [adminSession, user, accounts, persistDemo],
  );

  const closeBrowserSession = useCallback(
    async (session: BrowserSessionRecord): Promise<void> => {
      const authenticated = Boolean(user || adminSession);
      const endpoint = authenticated
        ? `/api/browser/close/${encodeURIComponent(session.id)}`
        : `/api/demo/browser-close/${encodeURIComponent(session.id)}`;
      const res = adminSession
        ? await adminFetch(adminSession, endpoint, { method: 'POST' })
        : user
          ? await authFetch(endpoint, { method: 'POST' })
          : await fetch(endpoint, { method: 'POST' });
      if (!res.ok && res.status !== 404) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Failed to close browser session.');
      }

      if (user && session.ownerId === user.uid && session.sessionStatus !== 'Closed') {
        const sessionRef = doc(db, 'browser_sessions', session.id);
        try {
          const snap = await getDoc(sessionRef);
          if (
            snap.exists() &&
            snap.data()['ownerId'] === user.uid &&
            snap.data()['sessionStatus'] !== 'Closed'
          ) {
            const safeTargetUrl = (
              session.targetUrl ||
              String(snap.data()['targetUrl'] ?? '') ||
              'https://megapersonals.eu/'
            ).slice(0, 512);
            await updateDoc(sessionRef, {
              sessionStatus: 'Closed',
              loginStatus: session.loginStatus,
              targetUrl: safeTargetUrl,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `browser_sessions/${session.id}`);
        }
      }

      setSessions((prev) => {
        const next = prev.map((item) =>
          item.id === session.id
            ? { ...item, sessionStatus: 'Closed' as const, updatedAtMs: Date.now() }
            : item,
        );
        if (!user && !adminSession) persistDemo({ sessions: next });
        return next;
      });

      await appendLog({
        action: 'Closed isolated browser session',
        category: 'Browser Session',
        targetLabel: session.megaEmail,
        status: 'Info',
        details: `Profile ${session.isolationProfile} terminated.`,
      });
    },
    [adminSession, user, appendLog, persistDemo],
  );

  const saveAdvertisement = useCallback(
    async (
      ad: Omit<AdvertisementRecord, 'id' | 'ownerId' | 'createdAtMs' | 'updatedAtMs'> & {
        id?: string;
      },
    ) => {
      const adId = ad.id || makeDocId('ad');
      if (user) {
        const path = `advertisements/${adId}`;
        try {
          const safeTitle = ad.title.trim().slice(0, 140);
          const safeDesc = ad.description.trim().slice(0, 2000);
          const safeCategory = (ad.category || 'Women Seeking Men').trim().slice(0, 80);
          const safeState = (ad.usState || 'Florida').trim().slice(0, 60);
          const safeCity = (ad.usCity || 'Miami').trim().slice(0, 80);
          const safeAccountId = (ad.accountId || '').slice(0, 128);
          if (ad.id) {
            await updateDoc(doc(db, 'advertisements', adId), {
              accountId: safeAccountId,
              title: safeTitle,
              description: safeDesc,
              category: safeCategory,
              usState: safeState,
              usCity: safeCity,
              draftStatus: ad.draftStatus,
              publishingStatus: ad.publishingStatus,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(doc(db, 'advertisements', adId), {
              ownerId: user.uid,
              accountId: safeAccountId,
              title: safeTitle,
              description: safeDesc,
              category: safeCategory,
              usState: safeState,
              usCity: safeCity,
              draftStatus: ad.draftStatus,
              publishingStatus: ad.publishingStatus,
              isDemo: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, ad.id ? OperationType.UPDATE : OperationType.CREATE, path);
        }
        await loadAuthenticatedWorkspace(user);
      } else {
        const now = Date.now();
        setAds((prev) => {
          const existingIdx = prev.findIndex((item) => item.id === adId);
          const record: AdvertisementRecord = {
            id: adId,
            ownerId: 'demo-operator',
            accountId: ad.accountId,
            title: ad.title.trim(),
            description: ad.description.trim(),
            category: ad.category,
            usState: ad.usState,
            usCity: ad.usCity,
            draftStatus: ad.draftStatus,
            publishingStatus: ad.publishingStatus,
            isDemo: ad.isDemo,
            createdAtMs: existingIdx >= 0 ? prev[existingIdx].createdAtMs : now,
            updatedAtMs: now,
          };
          const next =
            existingIdx >= 0
              ? prev.map((item) => (item.id === adId ? record : item))
              : [record, ...prev];
          persistDemo({ ads: next });
          return next;
        });
      }
      await appendLog({
        action: ad.id ? 'Updated advertisement draft' : 'Created advertisement draft',
        category: 'Advertisement',
        targetLabel: ad.title.trim(),
        status: 'Success',
        details: `${ad.usCity}, ${ad.usState} · ${ad.draftStatus}`,
      });
    },
    [user, appendLog, loadAuthenticatedWorkspace, persistDemo],
  );

  const deleteAdvertisement = useCallback(
    async (ad: AdvertisementRecord) => {
      if (user) {
        try {
          await deleteDoc(doc(db, 'advertisements', ad.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `advertisements/${ad.id}`);
        }
      }
      setAds((prev) => {
        const next = prev.filter((item) => item.id !== ad.id);
        if (!user) persistDemo({ ads: next });
        return next;
      });
      await appendLog({
        action: 'Deleted advertisement',
        category: 'Advertisement',
        targetLabel: ad.title,
        status: 'Warning',
        details: 'Advertisement removed from manager.',
      });
    },
    [user, appendLog, persistDemo],
  );

  const recordManualPublish = useCallback(
    async (ad: AdvertisementRecord, accountEmail: string, notes: string) => {
      const historyId = makeDocId('post');
      const locationLabel = `${ad.usCity}, ${ad.usState}`;
      if (user) {
        const safeEmail = (accountEmail.trim() || user.email || 'operator@local').slice(0, 254);
        const safeTitle = (ad.title.trim() || 'Advertisement Draft').slice(0, 140);
        const safeLoc = (locationLabel.trim() || 'United States').slice(0, 140);
        try {
          await setDoc(doc(db, 'posting_history', historyId), {
            ownerId: user.uid,
            advertisementId: ad.id,
            adTitle: safeTitle,
            accountEmail: safeEmail,
            locationLabel: safeLoc,
            method: 'Manual Publish Workflow',
            outcome: 'Awaiting Manual Verification',
            notes: notes.slice(0, 400),
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `posting_history/${historyId}`);
        }
        try {
          await updateDoc(doc(db, 'advertisements', ad.id), {
            draftStatus: 'Ready',
            publishingStatus: 'Manual Workflow Pending',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `advertisements/${ad.id}`);
        }
        await loadAuthenticatedWorkspace(user);
      } else {
        const item: PostingHistoryRecord = {
          id: historyId,
          ownerId: 'demo-operator',
          advertisementId: ad.id,
          adTitle: ad.title,
          accountEmail,
          locationLabel,
          method: 'Manual Publish Workflow',
          outcome: 'Awaiting Manual Verification',
          notes,
          createdAtMs: Date.now(),
        };
        setPostingHistory((prev) => {
          const next = [item, ...prev];
          persistDemo({ postingHistory: next });
          return next;
        });
        setAds((prev) => {
          const next = prev.map((a) =>
            a.id === ad.id
              ? { ...a, draftStatus: 'Ready' as const, publishingStatus: 'Manual Workflow Pending' as const }
              : a,
          );
          persistDemo({ ads: next });
          return next;
        });
      }

      await appendLog({
        action: 'Initiated manual publishing workflow',
        category: 'Advertisement',
        targetLabel: ad.title,
        status: 'Paused',
        details: `Prepared for ${accountEmail} in ${locationLabel}.`,
      });
    },
    [user, appendLog, loadAuthenticatedWorkspace, persistDemo],
  );

  const markAdPublished = useCallback(
    async (ad: AdvertisementRecord, accountEmail: string, notes = '') => {
      const historyId = makeDocId('post');
      const locationLabel = `${ad.usCity}, ${ad.usState}`.slice(0, 140);
      const safeNotes = (
        notes.trim() ||
        `Confirmed manually published via MegaPersonals portal (${ad.category} · ${locationLabel}).`
      ).slice(0, 400);

      if (user) {
        const safeEmail = (accountEmail.trim() || user.email || 'operator@local').slice(0, 254);
        const safeTitle = (ad.title.trim() || 'Advertisement Draft').slice(0, 140);
        try {
          await updateDoc(doc(db, 'advertisements', ad.id), {
            draftStatus: 'Ready',
            publishingStatus: 'Published Manually',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `advertisements/${ad.id}`);
        }
        try {
          await setDoc(doc(db, 'posting_history', historyId), {
            ownerId: user.uid,
            advertisementId: ad.id,
            adTitle: safeTitle,
            accountEmail: safeEmail,
            locationLabel,
            method: 'Manual Publish Workflow',
            outcome: 'Completed',
            notes: safeNotes,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `posting_history/${historyId}`);
        }
        await loadAuthenticatedWorkspace(user);
      } else {
        const now = Date.now();
        const item: PostingHistoryRecord = {
          id: historyId,
          ownerId: 'demo-operator',
          advertisementId: ad.id,
          adTitle: ad.title,
          accountEmail,
          locationLabel,
          method: 'Manual Publish Workflow',
          outcome: 'Completed',
          notes: safeNotes,
          createdAtMs: now,
        };
        setPostingHistory((prev) => {
          const next = [item, ...prev];
          persistDemo({ postingHistory: next });
          return next;
        });
        setAds((prev) => {
          const next = prev.map((a) =>
            a.id === ad.id
              ? {
                  ...a,
                  draftStatus: 'Ready' as const,
                  publishingStatus: 'Published Manually' as const,
                  updatedAtMs: now,
                }
              : a,
          );
          persistDemo({ ads: next });
          return next;
        });
      }

      await appendLog({
        action: 'Marked advertisement published manually',
        category: 'Advertisement',
        targetLabel: ad.title,
        status: 'Success',
        details: `Confirmed live for ${accountEmail} in ${locationLabel}.`,
      });
    },
    [user, appendLog, loadAuthenticatedWorkspace, persistDemo],
  );

  const createTokenReference = useCallback(
    async (input: {
      tokenReference: string;
      tokenType: TokenType;
      availableQuota: number;
      expiresAt: string;
      isUnlimited?: boolean;
    }) => {
      const tokenId = makeDocId('tok');
      const isUnlimited = Boolean(input.isUnlimited) || input.availableQuota >= 999999999;
      if (user) {
        try {
          await setDoc(doc(db, 'api_tokens', tokenId), {
            ownerId: user.uid,
            tokenReference: input.tokenReference.trim(),
            tokenType: input.tokenType,
            usageCount: 0,
            availableQuota: isUnlimited ? 999999999 : input.availableQuota,
            expiresAt: isUnlimited ? 'Never' : input.expiresAt,
            status: 'Active',
            isDemo: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `api_tokens/${tokenId}`);
        }
        await loadAuthenticatedWorkspace(user);
      } else {
        const tok: ApiTokenRecord = {
          id: tokenId,
          ownerId: 'demo-operator',
          tokenReference: input.tokenReference.trim(),
          tokenType: input.tokenType,
          usageCount: 0,
          availableQuota: isUnlimited ? 999999999 : input.availableQuota,
          isUnlimited,
          expiresAt: isUnlimited ? 'Never' : input.expiresAt,
          status: 'Active',
          isDemo: true,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        };
        setTokens((prev) => {
          const next = [tok, ...prev];
          persistDemo({ tokens: next });
          return next;
        });
      }
      await appendLog({
        action: 'Registered API token reference',
        category: 'Token',
        targetLabel: input.tokenReference.trim(),
        status: 'Success',
        details: `${input.tokenType} · Quota: ${isUnlimited ? 'Unlimited' : input.availableQuota}`,
      });
    },
    [user, appendLog, loadAuthenticatedWorkspace, persistDemo],
  );

  const revokeTokenReference = useCallback(
    async (token: ApiTokenRecord) => {
      if (user) {
        try {
          await updateDoc(doc(db, 'api_tokens', token.id), {
            tokenReference: token.tokenReference,
            usageCount: token.usageCount,
            availableQuota: token.availableQuota,
            expiresAt: token.expiresAt,
            status: 'Revoked',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `api_tokens/${token.id}`);
        }
      }
      setTokens((prev) => {
        const next = prev.map((t) =>
          t.id === token.id ? { ...t, status: 'Revoked' as const, updatedAtMs: Date.now() } : t,
        );
        if (!user) persistDemo({ tokens: next });
        return next;
      });
      await appendLog({
        action: 'Revoked API token reference',
        category: 'Token',
        targetLabel: token.tokenReference,
        status: 'Warning',
        details: 'Token reference marked Revoked.',
      });
    },
    [user, appendLog, persistDemo],
  );

  const saveSettings = useCallback(
    async (next: Omit<ApplicationSettingsRecord, 'ownerId' | 'updatedAtMs'>) => {
      if (user) {
        const path = `application_settings/${user.uid}`;
        try {
          const ref = doc(db, 'application_settings', user.uid);
          const snap = await getDoc(ref);
          const payload = {
            ownerId: user.uid,
            ...next,
            updatedAt: serverTimestamp(),
          };
          if (snap.exists()) {
            await updateDoc(ref, {
              defaultPlatform: next.defaultPlatform,
              browserTimeoutSec: next.browserTimeoutSec,
              pauseOnVerification: next.pauseOnVerification,
              strictSessionIsolation: next.strictSessionIsolation,
              maskPasswordsByDefault: next.maskPasswordsByDefault,
              rowsPerPage: next.rowsPerPage,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, payload);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
      const updated: ApplicationSettingsRecord = {
        ownerId: user?.uid ?? 'demo-operator',
        ...next,
        updatedAtMs: Date.now(),
      };
      setSettings(updated);
      if (!user) persistDemo({ settings: updated });
      await appendLog({
        action: 'Updated application settings',
        category: 'Settings',
        targetLabel: next.defaultPlatform,
        status: 'Success',
        details: `Timeout ${next.browserTimeoutSec}s · Rows/page ${next.rowsPerPage}`,
      });
    },
    [user, appendLog, persistDemo],
  );

  const importAccountsBulk = useCallback(
    async (
      rows: BulkImportCandidate[],
      options: {
        platform: PlatformType;
        markVerified: boolean;
        autoQueueAd?: boolean;
        adState?: string;
        adCity?: string;
      },
    ): Promise<ManagedAccount[]> => {
      if (rows.length === 0) return [];
      const shouldAutoQueue = options.autoQueueAd !== false;
      const maxNum = accounts.reduce((m, a) => Math.max(m, a.accountNumber), 0);

      if (adminSession) {
        if (adminSession.role !== 'super_admin') {
          throw new Error('Client viewer accounts are read-only.');
        }
        const created: ManagedAccount[] = [];
        for (const row of rows) {
          const res = await adminFetch(adminSession, '/api/provision/prepare', {
            method: 'POST',
            body: JSON.stringify({
              platform: options.platform,
              quantity: 1,
              username: row.username,
              gmailAddress: row.gmailAddress,
              gmailPassword: row.gmailPassword,
              megaEmail: row.megaEmail,
              megaPassword: row.megaPassword,
              associatedIp: row.associatedIp,
              oneClick: false,
              markVerified: options.markVerified,
              autoQueueAd: options.autoQueueAd !== false,
            }),
          });
          const data = (await res.json()) as {
            error?: string;
            items?: Array<{
              id: string;
              accountNumber: number;
              username: string;
              gmailAddress: string;
              gmailPasswordEncrypted: string;
              megaEmail: string;
              megaPasswordEncrypted: string;
              associatedIp: string;
              generatedToken: string;
              accountStatus: ManagedAccount['accountStatus'];
              verificationStatus: ManagedAccount['verificationStatus'];
              serviceMessage: string;
              createdAtMs?: number;
              updatedAtMs?: number;
            }>;
          };
          const item = data.items?.[0];
          if (!res.ok || !item?.id) {
            throw new Error(data.error || `Failed importing row ${row.rowNumber} (${row.megaEmail}).`);
          }
          const savedAt = Date.now();
          created.push({
            id: item.id,
            ownerId: `super-admin:${adminSession.username.toLowerCase()}`,
            accountNumber: item.accountNumber,
            platform: options.platform,
            username: item.username,
            gmailAddress: item.gmailAddress,
            gmailPasswordEncrypted: item.gmailPasswordEncrypted,
            megaEmail: item.megaEmail,
            megaPasswordEncrypted: item.megaPasswordEncrypted,
            associatedIp: item.associatedIp,
            generatedToken: item.generatedToken,
            tokenBalance: 999999999,
            accountStatus: item.accountStatus,
            verificationStatus: item.verificationStatus,
            isDemo: false,
            notes: item.serviceMessage,
            createdAtMs: item.createdAtMs ?? savedAt,
            updatedAtMs: item.updatedAtMs ?? savedAt,
          });
        }
        await loadAdminWorkspace(adminSession);
        return created;
      }

      if (user) {
        const created: ManagedAccount[] = [];
        for (let i = 0; i < rows.length; i += 1) {
          const row = rows[i];
          const res = await authFetch('/api/provision/prepare', {
            method: 'POST',
            body: JSON.stringify({
              platform: options.platform,
              quantity: 1,
              username: row.username,
              gmailAddress: row.gmailAddress,
              gmailPassword: row.gmailPassword,
              megaEmail: row.megaEmail,
              megaPassword: row.megaPassword,
              associatedIp: row.associatedIp,
              oneClick: false,
              markVerified: options.markVerified,
            }),
          });
          const data = (await res.json()) as {
            error?: string;
            items?: Array<{
              username: string;
              gmailAddress: string;
              gmailPasswordEncrypted: string;
              megaEmail: string;
              megaPasswordEncrypted: string;
              associatedIp: string;
              generatedToken: string;
              accountStatus: ManagedAccount['accountStatus'];
              verificationStatus: ManagedAccount['verificationStatus'];
              connectionStatus: AccountConnection['connectionStatus'];
              serviceMessage: string;
            }>;
          };
          if (!res.ok || !data.items?.[0]) {
            throw new Error(data.error || `Failed importing row ${row.rowNumber} (${row.megaEmail}).`);
          }
          const item = data.items[0];
          const accId = makeDocId('acc');
          const initialBalance = deriveDefaultTokenBalance(accId);
          try {
            await setDoc(doc(db, 'accounts', accId), {
              ownerId: user.uid,
              accountNumber: maxNum + i + 1,
              platform: options.platform,
              username: item.username.slice(0, 120),
              gmailAddress: item.gmailAddress.slice(0, 254),
              gmailPasswordEncrypted: item.gmailPasswordEncrypted,
              megaEmail: item.megaEmail.slice(0, 254),
              megaPasswordEncrypted: item.megaPasswordEncrypted,
              associatedIp: item.associatedIp.slice(0, 64),
              generatedToken: item.generatedToken.slice(0, 120),
              tokenBalance: initialBalance,
              accountStatus: item.accountStatus,
              verificationStatus: item.verificationStatus,
              isDemo: false,
              notes: 'Bulk imported existing authorized account.',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await setDoc(doc(db, 'account_connections', makeDocId('conn')), {
              ownerId: user.uid,
              accountId: accId,
              serviceName:
                options.platform === 'MegaPersonals Only' ? 'MegaPersonals Portal' : 'Gmail OAuth',
              connectionStatus: item.connectionStatus,
              lastCheckedAt: serverTimestamp(),
              createdAt: serverTimestamp(),
            });
            await setDoc(doc(db, 'api_tokens', makeDocId('tok')), {
              ownerId: user.uid,
              tokenReference: item.generatedToken.slice(0, 100),
              tokenType: 'MegaPersonals Partner API',
              usageCount: 0,
              availableQuota: 999999999,
              expiresAt: 'Never',
              status: 'Active',
              isDemo: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (shouldAutoQueue) {
              const adDraft = buildAutoQueuedAdDraft({
                accountId: accId,
                username: item.username,
                accountIndex: maxNum + i,
                usState: options.adState,
                usCity: options.adCity,
              });
              const adId = makeDocId('ad');
              await setDoc(doc(db, 'advertisements', adId), {
                ownerId: user.uid,
                ...adDraft,
                isDemo: false,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              await setDoc(doc(db, 'posting_history', makeDocId('post')), {
                ownerId: user.uid,
                advertisementId: adId,
                adTitle: adDraft.title,
                accountEmail: item.megaEmail.slice(0, 254),
                locationLabel: `${adDraft.usCity}, ${adDraft.usState}`.slice(0, 140),
                method: 'Manual Publish Workflow',
                outcome: 'Awaiting Manual Verification',
                notes: 'Auto-queued during bulk account import. Open Browser to review and submit.',
                createdAt: serverTimestamp(),
              });
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `accounts/${accId}`);
          }
          created.push({
            id: accId,
            ownerId: user.uid,
            accountNumber: maxNum + i + 1,
            platform: options.platform,
            username: item.username,
            gmailAddress: item.gmailAddress,
            gmailPasswordEncrypted: item.gmailPasswordEncrypted,
            megaEmail: item.megaEmail,
            megaPasswordEncrypted: item.megaPasswordEncrypted,
            associatedIp: item.associatedIp,
            generatedToken: item.generatedToken,
            tokenBalance: initialBalance,
            accountStatus: item.accountStatus,
            verificationStatus: item.verificationStatus,
            isDemo: false,
            notes: 'Bulk imported existing authorized account.',
            createdAtMs: Date.now(),
            updatedAtMs: Date.now(),
          });
        }
        await appendLog({
          action: shouldAutoQueue
            ? `Bulk imported ${created.length} account(s) & queued ${created.length} ad(s)`
            : `Bulk imported ${created.length} existing account(s)`,
          category: 'Provisioning',
          targetLabel: `${created.length} accounts`,
          status: 'Success',
          details: `Imported via Bulk Import with unlimited tokens (${options.platform}).`,
        });
        await loadAuthenticatedWorkspace(user);
        return created;
      }

      // Local workspace bulk import
      const createdDemo: ManagedAccount[] = [];
      const createdTokens: ApiTokenRecord[] = [];
      const createdAds: AdvertisementRecord[] = [];
      const createdHistory: PostingHistoryRecord[] = [];
      const now = Date.now();
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const accId = makeDocId('local_acc');
        const tokenCode = makeUnlimitedTokenCode();
        setLocalAccountSecrets(accId, row.gmailPassword, row.megaPassword);
        createdDemo.push({
          id: accId,
          ownerId: 'demo-operator',
          accountNumber: maxNum + i + 1,
          platform: options.platform,
          username: row.username,
          gmailAddress: row.gmailAddress,
          gmailPasswordEncrypted: `demo:masked:${row.gmailPassword}`,
          megaEmail: row.megaEmail,
          megaPasswordEncrypted: `demo:masked:${row.megaPassword}`,
          associatedIp: row.associatedIp,
          generatedToken: tokenCode,
          tokenBalance: deriveDefaultTokenBalance(accId),
          accountStatus: options.markVerified ? 'Active' : 'Pending',
          verificationStatus: options.markVerified ? 'Verified' : 'Pending Verification',
          isDemo: true,
          notes: 'Bulk imported existing authorized account (local workspace).',
          createdAtMs: now + i,
          updatedAtMs: now + i,
        });
        createdTokens.push({
          id: makeDocId('local_tok'),
          ownerId: 'demo-operator',
          tokenReference: tokenCode,
          tokenType: 'MegaPersonals Partner API',
          usageCount: 0,
          availableQuota: 999999999,
          isUnlimited: true,
          expiresAt: 'Never',
          status: 'Active',
          isDemo: true,
          createdAtMs: now + i,
          updatedAtMs: now + i,
        });
        if (shouldAutoQueue) {
          const adDraft = buildAutoQueuedAdDraft({
            accountId: accId,
            username: row.username,
            accountIndex: maxNum + i,
            usState: options.adState,
            usCity: options.adCity,
          });
          const adId = makeDocId('local_ad');
          createdAds.push({
            id: adId,
            ownerId: 'demo-operator',
            ...adDraft,
            isDemo: true,
            createdAtMs: now + i,
            updatedAtMs: now + i,
          });
          createdHistory.push({
            id: makeDocId('local_post'),
            ownerId: 'demo-operator',
            advertisementId: adId,
            adTitle: adDraft.title,
            accountEmail: row.megaEmail,
            locationLabel: `${adDraft.usCity}, ${adDraft.usState}`,
            method: 'Manual Publish Workflow',
            outcome: 'Awaiting Manual Verification',
            notes: 'Auto-queued during bulk account import. Open Browser to review and submit.',
            createdAtMs: now + i,
          });
        }
      }
      const nextAccounts = [...accounts, ...createdDemo];
      const nextTokens = [...createdTokens, ...tokens];
      const nextAds = [...createdAds, ...ads];
      const nextHistory = [...createdHistory, ...postingHistory];
      setAccounts(nextAccounts);
      setTokens(nextTokens);
      setAds(nextAds);
      setPostingHistory(nextHistory);
      persistDemo({
        accounts: nextAccounts,
        tokens: nextTokens,
        ads: nextAds,
        postingHistory: nextHistory,
      });
      await appendLog({
        action: shouldAutoQueue
          ? `Bulk imported ${createdDemo.length} account(s) & queued ${createdAds.length} ad(s)`
          : `Bulk imported ${createdDemo.length} existing account(s)`,
        category: 'Provisioning',
        targetLabel: `${createdDemo.length} accounts`,
        status: 'Success',
        details: `Imported locally with unlimited tokens (${options.platform}).`,
      });
      return createdDemo;
    },
    [user, accounts, tokens, ads, postingHistory, appendLog, loadAuthenticatedWorkspace, persistDemo],
  );

  const bulkUpdateAccountStatus = useCallback(
    async (selected: ManagedAccount[], nextStatus: ManagedAccount['accountStatus']) => {
      if (selected.length === 0) return;
      const idSet = new Set(selected.map((a) => a.id));
      if (adminSession) {
        if (adminSession.role !== 'super_admin') {
          throw new Error('Client viewer accounts are read-only.');
        }
        for (const acc of selected) {
          const res = await adminFetch(
            adminSession,
            `/api/admin/accounts/${encodeURIComponent(acc.id)}`,
            { method: 'PATCH', body: JSON.stringify({ accountStatus: nextStatus }) },
          );
          const data = (await res.json()) as { error?: string };
          if (!res.ok) throw new Error(data.error || `Unable to update account ${acc.id}.`);
        }
        await loadAdminWorkspace(adminSession);
      } else if (user) {
        for (const acc of selected) {
          try {
            await updateDoc(doc(db, 'accounts', acc.id), {
              accountStatus: nextStatus,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `accounts/${acc.id}`);
          }
        }
        await loadAuthenticatedWorkspace(user);
      } else {
        setAccounts((prev) => {
          const next = prev.map((a) =>
            idSet.has(a.id) ? { ...a, accountStatus: nextStatus, updatedAtMs: Date.now() } : a,
          );
          persistDemo({ accounts: next });
          return next;
        });
      }
      await appendLog({
        action: `Bulk updated ${selected.length} account(s) to ${nextStatus}`,
        category: 'Provisioning',
        targetLabel: `${selected.length} accounts`,
        status: 'Success',
        details: `Status updated in bulk to ${nextStatus}.`,
      });
    },
    [adminSession, user, appendLog, loadAdminWorkspace, loadAuthenticatedWorkspace, persistDemo],
  );

  const bulkDeleteAccounts = useCallback(
    async (selected: ManagedAccount[]) => {
      if (selected.length === 0) return;
      const idSet = new Set(selected.map((a) => a.id));
      if (adminSession) {
        if (adminSession.role !== 'super_admin') {
          throw new Error('Client viewer accounts are read-only.');
        }
        for (const acc of selected) {
          const res = await adminFetch(
            adminSession,
            `/api/admin/accounts/${encodeURIComponent(acc.id)}`,
            { method: 'DELETE' },
          );
          const data = (await res.json()) as { error?: string };
          if (!res.ok) throw new Error(data.error || `Unable to delete account ${acc.id}.`);
        }
        await loadAdminWorkspace(adminSession);
      } else if (user) {
        for (const acc of selected) {
          try {
            await deleteDoc(doc(db, 'accounts', acc.id));
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `accounts/${acc.id}`);
          }
        }
        setAccounts((prev) => prev.filter((a) => !idSet.has(a.id)));
      } else {
        setAccounts((prev) => {
          const next = prev.filter((a) => !idSet.has(a.id));
          persistDemo({ accounts: next });
          return next;
        });
      }
      await appendLog({
        action: `Bulk deleted ${selected.length} account(s)`,
        category: 'Provisioning',
        targetLabel: `${selected.length} accounts`,
        status: 'Warning',
        details: 'Removed selected account records.',
      });
    },
    [adminSession, user, appendLog, loadAdminWorkspace, persistDemo],
  );

  const bulkUpdateAdStatus = useCallback(
    async (
      selected: AdvertisementRecord[],
      updates: {
        draftStatus?: AdvertisementRecord['draftStatus'];
        publishingStatus?: AdvertisementRecord['publishingStatus'];
      },
    ) => {
      if (selected.length === 0) return;
      const idSet = new Set(selected.map((a) => a.id));
      if (user) {
        for (const ad of selected) {
          try {
            await updateDoc(doc(db, 'advertisements', ad.id), {
              ...(updates.draftStatus ? { draftStatus: updates.draftStatus } : {}),
              ...(updates.publishingStatus ? { publishingStatus: updates.publishingStatus } : {}),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `advertisements/${ad.id}`);
          }
        }
        await loadAuthenticatedWorkspace(user);
      } else {
        setAds((prev) => {
          const next = prev.map((a) =>
            idSet.has(a.id)
              ? {
                  ...a,
                  ...(updates.draftStatus ? { draftStatus: updates.draftStatus } : {}),
                  ...(updates.publishingStatus ? { publishingStatus: updates.publishingStatus } : {}),
                  updatedAtMs: Date.now(),
                }
              : a,
          );
          persistDemo({ ads: next });
          return next;
        });
      }
      await appendLog({
        action: `Bulk updated ${selected.length} advertisement(s)`,
        category: 'Advertisement',
        targetLabel: `${selected.length} ads`,
        status: 'Success',
        details: `Applied ${updates.draftStatus ?? updates.publishingStatus ?? 'status'} update.`,
      });
    },
    [user, appendLog, loadAuthenticatedWorkspace, persistDemo],
  );

  const bulkDeleteAds = useCallback(
    async (selected: AdvertisementRecord[]) => {
      if (selected.length === 0) return;
      const idSet = new Set(selected.map((a) => a.id));
      if (user) {
        for (const ad of selected) {
          try {
            await deleteDoc(doc(db, 'advertisements', ad.id));
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `advertisements/${ad.id}`);
          }
        }
      }
      setAds((prev) => {
        const next = prev.filter((a) => !idSet.has(a.id));
        if (!user) persistDemo({ ads: next });
        return next;
      });
      await appendLog({
        action: `Bulk deleted ${selected.length} advertisement(s)`,
        category: 'Advertisement',
        targetLabel: `${selected.length} ads`,
        status: 'Warning',
        details: 'Removed selected advertisement drafts.',
      });
    },
    [user, appendLog, persistDemo],
  );

  const dismissLocalSyncPrompt = useCallback(() => {
    setLocalPendingSync({ accounts: 0, ads: 0 });
  }, []);

  const syncLocalWorkspaceToCloud = useCallback(async () => {
    if (!user) return { syncedAccounts: 0, syncedAds: 0 };
    setSyncingLocal(true);
    setErrorBanner(null);
    try {
      const demo = loadDemoWorkspace();
      const existingEmails = new Set(accounts.map((a) => a.megaEmail.toLowerCase()));
      const customAccounts = demo.accounts.filter(
        (a) => !SEED_ACCOUNT_IDS.has(a.id) && !existingEmails.has(a.megaEmail.toLowerCase()),
      );
      const customAds = demo.ads.filter((a) => !SEED_AD_IDS.has(a.id));

      const accountIdMap = new Map<string, string>();
      const maxNum = accounts.reduce((m, a) => Math.max(m, a.accountNumber), 0);

      for (let i = 0; i < customAccounts.length; i += 1) {
        const acc = customAccounts[i];
        const secrets = getLocalAccountSecrets(acc);
        const res = await authFetch('/api/provision/prepare', {
          method: 'POST',
          body: JSON.stringify({
            platform: acc.platform,
            quantity: 1,
            username: acc.username,
            gmailAddress: acc.gmailAddress,
            gmailPassword: secrets.gmailPassword,
            megaEmail: acc.megaEmail,
            megaPassword: secrets.megaPassword,
            associatedIp: acc.associatedIp,
            oneClick: false,
            markVerified: acc.verificationStatus === 'Verified',
          }),
        });
        const data = (await res.json()) as {
          items?: Array<{
            username: string;
            gmailAddress: string;
            gmailPasswordEncrypted: string;
            megaEmail: string;
            megaPasswordEncrypted: string;
            associatedIp: string;
            generatedToken: string;
            accountStatus: ManagedAccount['accountStatus'];
            verificationStatus: ManagedAccount['verificationStatus'];
          }>;
        };
        if (!res.ok || !data.items?.[0]) continue;
        const item = data.items[0];
        const newAccId = makeDocId('acc');
        accountIdMap.set(acc.id, newAccId);
        const safeIp = (item.associatedIp && item.associatedIp.length >= 7 ? item.associatedIp : '198.51.100.10').slice(0, 64);
        const safeToken = (acc.generatedToken || item.generatedToken || 'MP-UNL-SYNC').slice(0, 100);
        try {
          await setDoc(doc(db, 'accounts', newAccId), {
            ownerId: user.uid,
            accountNumber: maxNum + i + 1,
            platform: acc.platform,
            username: item.username.slice(0, 120),
            gmailAddress: item.gmailAddress.slice(0, 254),
            gmailPasswordEncrypted: item.gmailPasswordEncrypted,
            megaEmail: item.megaEmail.slice(0, 254),
            megaPasswordEncrypted: item.megaPasswordEncrypted,
            associatedIp: safeIp,
            generatedToken: safeToken,
            tokenBalance: getAccountTokenBalance(acc),
            accountStatus: acc.accountStatus,
            verificationStatus: acc.verificationStatus,
            isDemo: false,
            notes: (acc.notes || 'Synced from Local Workspace.').slice(0, 500),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await setDoc(doc(db, 'api_tokens', makeDocId('tok')), {
            ownerId: user.uid,
            tokenReference: safeToken,
            tokenType: 'MegaPersonals Partner API',
            usageCount: 0,
            availableQuota: 999999999,
            expiresAt: 'Never',
            status: 'Active',
            isDemo: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `accounts/${newAccId}`);
        }
      }

      for (const ad of customAds) {
        const newAdId = makeDocId('ad');
        const safeDesc = ad.description.trim();
        const safeTitle = ad.title.trim();
        const safeState = ad.usState.trim();
        const safeCity = ad.usCity.trim();
        try {
          await setDoc(doc(db, 'advertisements', newAdId), {
            ownerId: user.uid,
            accountId: (accountIdMap.get(ad.accountId) ?? ad.accountId).slice(0, 128),
            title: (safeTitle.length >= 3 ? safeTitle : 'Advertisement Draft').slice(0, 140),
            description: (safeDesc.length >= 10 ? safeDesc : `${safeDesc} — ready for manual publishing review.`).slice(0, 2000),
            category: (ad.category || 'Women Seeking Men').slice(0, 80),
            usState: (safeState.length >= 2 ? safeState : 'Florida').slice(0, 60),
            usCity: (safeCity.length >= 2 ? safeCity : 'Miami').slice(0, 80),
            draftStatus: ad.draftStatus,
            publishingStatus: ad.publishingStatus,
            isDemo: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `advertisements/${newAdId}`);
        }
      }

      // Reset local custom items back to clean seed after successful sync
      persistDemo({
        accounts: demo.accounts.filter((a) => SEED_ACCOUNT_IDS.has(a.id)),
        ads: demo.ads.filter((a) => SEED_AD_IDS.has(a.id)),
      });
      setLocalPendingSync({ accounts: 0, ads: 0 });

      await appendLog({
        action: `Synced ${customAccounts.length} local account(s) and ${customAds.length} ad(s) to cloud`,
        category: 'Provisioning',
        targetLabel: user.email || 'Cloud Workspace',
        status: 'Success',
        details: 'Encrypted credentials and migrated records from Local Workspace to Firestore.',
      });
      await loadAuthenticatedWorkspace(user);
      return { syncedAccounts: customAccounts.length, syncedAds: customAds.length };
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to sync local workspace to cloud.');
      return { syncedAccounts: 0, syncedAds: 0 };
    } finally {
      setSyncingLocal(false);
    }
  }, [user, accounts, appendLog, loadAuthenticatedWorkspace, persistDemo]);

  const demoAccountCount = accounts.filter(
    (a) => a.isDemo || SEED_ACCOUNT_IDS.has(a.id),
  ).length;

  const clearDemoRecords = useCallback(async () => {
    const demoAccs = accounts.filter((a) => a.isDemo || SEED_ACCOUNT_IDS.has(a.id));
    const demoAccIds = new Set(demoAccs.map((a) => a.id));
    const demoAdList = ads.filter((a) => a.isDemo || SEED_AD_IDS.has(a.id));
    const demoAdIds = new Set(demoAdList.map((a) => a.id));
    const demoTokList = tokens.filter((t) => t.isDemo);
    const demoTokIds = new Set(demoTokList.map((t) => t.id));
    const demoConns = connections.filter((c) => demoAccIds.has(c.accountId));
    const demoConnIds = new Set(demoConns.map((c) => c.id));
    const demoSess = sessions.filter((s) => demoAccIds.has(s.accountId));
    const demoSessIds = new Set(demoSess.map((s) => s.id));

    if (
      demoAccs.length === 0 &&
      demoAdList.length === 0 &&
      demoTokList.length === 0
    ) {
      return { deletedAccounts: 0, deletedAds: 0, deletedTokens: 0 };
    }

    if (user) {
      for (const acc of demoAccs) {
        try {
          await deleteDoc(doc(db, 'accounts', acc.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `accounts/${acc.id}`);
        }
      }
      for (const ad of demoAdList) {
        try {
          await deleteDoc(doc(db, 'advertisements', ad.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `advertisements/${ad.id}`);
        }
      }
      for (const tok of demoTokList) {
        try {
          await deleteDoc(doc(db, 'api_tokens', tok.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `api_tokens/${tok.id}`);
        }
      }
      for (const conn of demoConns) {
        try {
          await deleteDoc(doc(db, 'account_connections', conn.id));
        } catch {
          // Ignore non-fatal connection cleanup errors
        }
      }
      for (const sess of demoSess) {
        try {
          await deleteDoc(doc(db, 'browser_sessions', sess.id));
        } catch {
          // Ignore non-fatal session cleanup errors
        }
      }
    }

    const nextAccounts = accounts.filter((a) => !demoAccIds.has(a.id));
    const nextAds = ads.filter((a) => !demoAdIds.has(a.id));
    const nextTokens = tokens.filter((t) => !demoTokIds.has(t.id));
    const nextConnections = connections.filter((c) => !demoConnIds.has(c.id));
    const nextSessions = sessions.filter((s) => !demoSessIds.has(s.id));

    setAccounts(nextAccounts);
    setAds(nextAds);
    setTokens(nextTokens);
    setConnections(nextConnections);
    setSessions(nextSessions);

    if (!user) {
      const secrets = loadLocalSecrets();
      for (const id of demoAccIds) {
        delete secrets[id];
      }
      saveLocalSecrets(secrets);
      persistDemo({
        accounts: nextAccounts,
        ads: nextAds,
        tokens: nextTokens,
        connections: nextConnections,
        sessions: nextSessions,
      });
    }

    await appendLog({
      action: `Deleted ${demoAccs.length} DEMO account(s) and sample records`,
      category: 'Provisioning',
      targetLabel: `${demoAccs.length} DEMO accounts`,
      status: 'Warning',
      details: `Removed ${demoAccs.length} demo account(s), ${demoAdList.length} demo ad(s), and ${demoTokList.length} demo token(s).`,
    });

    return {
      deletedAccounts: demoAccs.length,
      deletedAds: demoAdList.length,
      deletedTokens: demoTokList.length,
    };
  }, [user, accounts, ads, tokens, connections, sessions, appendLog, persistDemo]);

  return {
    user,
    authReady,
    loading,
    errorBanner,
    setErrorBanner,
    signInWithGoogle,
    logOut,
    accounts,
    connections,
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
  };
}
