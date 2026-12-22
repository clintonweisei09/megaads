import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  FieldValue,
  type QueryDocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';
import { adminFirestore, requireAuth, type AuthRequest } from './src/server/authMiddleware.ts';
import {
  checkLoginRateLimit,
  claimInitialAdminCredentials,
  clearLoginFailures,
  createAdminSessionToken,
  getAdminAuthStatus,
  recordLoginFailure,
  revokeAdminSessionToken,
  verifyAdminCredentials,
  verifyAdminSessionToken,
  verifyClientViewerCredentials,
} from './src/server/adminAuth.ts';
import {
  decryptCredential,
  encryptCredential,
  isDecryptAuthError,
  isEncryptedPayload,
} from './src/server/crypto.ts';
import { readDefaultAccountProfile } from './src/server/defaultAccountProfile.ts';
import { browserManager, type BrowserInteractionAction } from './src/server/browserManager.ts';
import {
  buildAutoQueuedAdDraft,
  buildDemoEmailAddress,
  isValidIpOrProxyAddress,
  MAX_PROVISION_QUANTITY,
} from './src/utils/accountLogic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SHARED_CLIENT_WORKSPACE_ID = 'render-client-workspace';

const PORT = Number(process.env.PORT ?? 3000);
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(
  (
    err: { type?: string; status?: number } | undefined,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (err && err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (err && err.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    next(err);
  },
);

function isValidEmail(email: unknown): email is string {
  return (
    typeof email === 'string' &&
    email.length >= 3 &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

function hasPortalRole(
  user: AuthRequest['user'],
  role: 'super_admin' | 'client_viewer',
): boolean {
  return Boolean(user && 'role' in user && user.role === role);
}

function canViewSharedAccounts(user: AuthRequest['user']): boolean {
  return hasPortalRole(user, 'super_admin') || hasPortalRole(user, 'client_viewer');
}

function rejectClientViewer(req: AuthRequest, res: express.Response): boolean {
  if (!hasPortalRole(req.user, 'client_viewer')) return false;
  res.status(403).json({ error: 'Client viewer access is read-only.' });
  return true;
}

function timestampToMillis(value: unknown): number {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof value.toMillis === 'function'
  ) {
    return value.toMillis();
  }
  return typeof value === 'number' ? value : Date.now();
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'megapersonals-automation-manager' });
});

app.get('/api/auth/admin/status', (_req, res) => {
  const status = getAdminAuthStatus();
  res.json({
    needsSetup: status.needsSetup,
    usernameHint: status.usernameHint,
    clientViewerAvailable: Boolean(
      process.env['CLIENT_VIEWER_USERNAME']?.trim() &&
        process.env['CLIENT_VIEWER_PASSWORD']?.trim(),
    ),
  });
});

app.post('/api/auth/admin/setup', (req, res) => {
  const { username, password, backupPassword } = (req.body ?? {}) as {
    username?: unknown;
    password?: unknown;
    backupPassword?: unknown;
  };
  if (typeof username !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Username and primary password are required.' });
    return;
  }
  const result = claimInitialAdminCredentials({
    username,
    password,
    backupPassword: typeof backupPassword === 'string' ? backupPassword : undefined,
  });
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  const { token, payload } = createAdminSessionToken(result.record.username);
  res.status(201).json({
    token,
    username: payload.username,
    role: payload.role,
    expiresAt: payload.exp,
  });
});

app.post('/api/auth/admin/login', (req, res) => {
  const ipKey = String(req.ip || req.socket.remoteAddress || 'unknown');
  const limitCheck = checkLoginRateLimit(ipKey);
  if (!limitCheck.allowed) {
    res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
    res.status(429).json({
      error: `Too many failed login attempts. Try again in ${Math.ceil(limitCheck.retryAfterSec / 60)} minute(s).`,
    });
    return;
  }

  const { username, password } = (req.body ?? {}) as {
    username?: unknown;
    password?: unknown;
  };
  if (typeof username !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const result = verifyAdminCredentials(username, password);
  if (!result.ok) {
    const viewer = verifyClientViewerCredentials(username, password);
    if (viewer.ok) {
      clearLoginFailures(ipKey);
      const { token, payload } = createAdminSessionToken(
        viewer.username,
        undefined,
        'client_viewer',
      );
      res.json({
        token,
        username: payload.username,
        role: payload.role,
        expiresAt: payload.exp,
      });
      return;
    }
    if (result.status === 401 || result.status === 409) {
      recordLoginFailure(ipKey);
    }
    res.status(result.status).json({ error: result.error });
    return;
  }

  clearLoginFailures(ipKey);
  const { token, payload } = createAdminSessionToken(result.username);
  res.json({
    token,
    username: payload.username,
    role: payload.role,
    expiresAt: payload.exp,
  });
});

app.get('/api/auth/admin/session', (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ authenticated: false, error: 'Missing session token.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyAdminSessionToken(token);
  if (!payload) {
    res.status(401).json({ authenticated: false, error: 'Invalid or expired session.' });
    return;
  }
  res.json({
    authenticated: true,
    username: payload.username,
    role: payload.role,
    expiresAt: payload.exp,
  });
});

app.post('/api/auth/admin/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    revokeAdminSessionToken(authHeader.slice('Bearer '.length).trim());
  }
  res.json({ ok: true });
});

app.post('/api/crypto/encrypt', requireAuth, (req: AuthRequest, res) => {
  try {
    if (rejectClientViewer(req, res)) return;
    const { gmailPassword, megaPassword } = req.body as {
      gmailPassword?: unknown;
      megaPassword?: unknown;
    };
    const hasGmail = typeof gmailPassword === 'string' && gmailPassword.length > 0;
    const hasMega = typeof megaPassword === 'string' && megaPassword.length > 0;
    if (!hasGmail && !hasMega) {
      res.status(400).json({ error: 'Provide at least one password to encrypt.' });
      return;
    }
    if (hasGmail && ((gmailPassword as string).length < 4 || (gmailPassword as string).length > 200)) {
      res.status(400).json({ error: 'Gmail password must be between 4 and 200 characters.' });
      return;
    }
    if (hasMega && ((megaPassword as string).length < 4 || (megaPassword as string).length > 200)) {
      res.status(400).json({ error: 'MegaPersonals password must be between 4 and 200 characters.' });
      return;
    }
    const result: { gmailPasswordEncrypted?: string; megaPasswordEncrypted?: string } = {};
    if (hasGmail) {
      result.gmailPasswordEncrypted = encryptCredential(gmailPassword as string);
    }
    if (hasMega) {
      result.megaPasswordEncrypted = encryptCredential(megaPassword as string);
    }
    res.json(result);
  } catch (error) {
    console.error('Encryption failed:', error);
    res.status(500).json({ error: 'Unable to encrypt account credentials.' });
  }
});

app.post('/api/crypto/decrypt', requireAuth, (req: AuthRequest, res) => {
  try {
    if (rejectClientViewer(req, res)) return;
    const { gmailPasswordEncrypted, megaPasswordEncrypted } = req.body as {
      gmailPasswordEncrypted?: unknown;
      megaPasswordEncrypted?: unknown;
    };

    if (
      typeof gmailPasswordEncrypted !== 'string' ||
      typeof megaPasswordEncrypted !== 'string' ||
      !isEncryptedPayload(gmailPasswordEncrypted) ||
      !isEncryptedPayload(megaPasswordEncrypted)
    ) {
      res.status(400).json({ error: 'Valid encrypted payloads are required.' });
      return;
    }

    const gmailPassword = decryptCredential(gmailPasswordEncrypted);
    const megaPassword = decryptCredential(megaPasswordEncrypted);
    res.json({ gmailPassword, megaPassword });
  } catch (error) {
    if (isDecryptAuthError(error)) {
      res.status(422).json({
        code: 'KEY_MISMATCH',
        error:
          'This credential was encrypted with an older key. Click Edit on the account to re-save the password permanently.',
      });
      return;
    }
    console.error('Decryption error:', error);
    res.status(500).json({
      error: 'Unable to decrypt stored credential due to a server error.',
    });
  }
});

app.post('/api/provision/prepare', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (hasPortalRole(req.user, 'client_viewer')) {
      res.status(403).json({ error: 'Client viewer accounts are read-only.' });
      return;
    }
    if (hasPortalRole(req.user, 'super_admin') && !adminFirestore) {
      res.status(503).json({
        error: 'Shared account storage is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON in Render.',
      });
      return;
    }
    const {
      platform,
      quantity,
      username,
      gmailAddress,
      gmailPassword,
      megaEmail,
      megaPassword,
      associatedIp,
      authorizedTokenRef,
      oneClick,
      markVerified,
      adCategory,
      adState,
      adCity,
    } = req.body as Record<string, unknown>;

    const allowedPlatforms = ['MegaPersonals + Gmail', 'MegaPersonals Only', 'Gmail Authorized Sync'];
    if (typeof platform !== 'string' || !allowedPlatforms.includes(platform)) {
      res.status(400).json({ error: 'Invalid platform selection.' });
      return;
    }
    const shouldQueueSharedAds = platform !== 'Gmail Authorized Sync';

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_PROVISION_QUANTITY) {
      res.status(400).json({
        error: `Account quantity must be an integer between 1 and ${MAX_PROVISION_QUANTITY}.`,
      });
      return;
    }

    const operatorEmail = req.user?.email;
    const isOneClick = Boolean(oneClick);
    const isVerifiedExisting = Boolean(markVerified);
    const hasProvidedGmail = typeof gmailAddress === 'string' && Boolean(gmailAddress.trim());
    const hasProvidedMega = typeof megaEmail === 'string' && Boolean(megaEmail.trim());
    const generatedDemoEmail = isOneClick && !hasProvidedGmail && !hasProvidedMega;

    const resolvedGmailBase =
      hasProvidedGmail
        ? gmailAddress.trim()
        : generatedDemoEmail
          ? 'demooperator@example.com'
          : isOneClick && operatorEmail && isValidEmail(operatorEmail)
          ? operatorEmail
          : '';

    const resolvedMegaBase =
      hasProvidedMega
        ? megaEmail.trim()
        : resolvedGmailBase;

    if (platform !== 'MegaPersonals Only' && !isValidEmail(resolvedGmailBase)) {
      res.status(400).json({ error: 'Please supply a valid existing authorized Gmail address.' });
      return;
    }
    if (!isValidEmail(resolvedMegaBase)) {
      res.status(400).json({ error: 'Please supply a valid MegaPersonals account email.' });
      return;
    }

    const resolvedIp =
      typeof associatedIp === 'string' && associatedIp.trim()
        ? associatedIp.trim().slice(0, 64)
        : '198.51.100.10';
    if (!isValidIpOrProxyAddress(resolvedIp)) {
      res.status(400).json({
        error: 'Enter an IPv4/IPv6 address or proxy address with a port. Do not include proxy credentials.',
      });
      return;
    }

    const baseUsername =
      typeof username === 'string' && username.trim().length >= 2
        ? username.trim().replace(/\s+/g, '_').slice(0, 48)
        : resolvedMegaBase.split('@')[0].slice(0, 40);

    const hasTokenRef = typeof authorizedTokenRef === 'string' && authorizedTokenRef.trim().length > 0;
    const batchTag = crypto.randomBytes(2).toString('hex');

    const preparedItems = Array.from({ length: qty }, (_, idx) => {
      const aliasSuffix = isOneClick || qty > 1 ? `+mp${batchTag}${idx + 1}` : '';
      const [gLocal, gDomain] = resolvedGmailBase.split('@');
      const [mLocal, mDomain] = resolvedMegaBase.split('@');
      const demoEmail = buildDemoEmailAddress(batchTag, idx + 1);

      const gPass =
        typeof gmailPassword === 'string' && gmailPassword.length >= 4
          ? gmailPassword
          : `Mp!${crypto.randomBytes(6).toString('base64url')}`;
      const mPass =
        typeof megaPassword === 'string' && megaPassword.length >= 4
          ? megaPassword
          : `Mp!${crypto.randomBytes(6).toString('base64url')}`;

      const generatedToken =
        hasTokenRef && qty === 1
          ? String(authorizedTokenRef).trim().slice(0, 64)
          : `MP-UNL-${crypto.randomBytes(3).toString('hex').toUpperCase()}-INF`;

      const accountUsername =
        qty > 1 ? `${baseUsername}_${idx + 1}` : baseUsername;

      return {
        username: accountUsername,
        gmailAddress: generatedDemoEmail
          ? demoEmail
          : aliasSuffix
            ? `${gLocal.split('+')[0]}${aliasSuffix}@${gDomain}`
            : resolvedGmailBase,
        gmailPasswordEncrypted: encryptCredential(gPass),
        megaEmail: generatedDemoEmail
          ? demoEmail
          : aliasSuffix
            ? `${mLocal.split('+')[0]}${aliasSuffix}@${mDomain}`
            : resolvedMegaBase,
        megaPasswordEncrypted: encryptCredential(mPass),
        associatedIp: resolvedIp,
        generatedToken,
        accountStatus: isVerifiedExisting ? ('Active' as const) : ('Pending' as const),
        verificationStatus: isVerifiedExisting
          ? ('Verified' as const)
          : ('Pending Verification' as const),
        connectionStatus:
          hasTokenRef || isVerifiedExisting
            ? ('Connected' as const)
            : ('Awaiting Verification' as const),
        serviceMessage: generatedDemoEmail
          ? 'DEMO workspace record with a non-deliverable example.com email placeholder; no mailbox was created.'
          : isVerifiedExisting
          ? 'Existing verified MegaPersonals account imported with encrypted credentials and unlimited token.'
          : isOneClick
            ? 'One-click authorized workspace profile prepared & encrypted with unlimited token. Open Browser to complete portal login.'
            : 'Configuration validated and encrypted at rest with unlimited token. Complete portal sign-in via Open Browser.',
      };
    });

    let responseItems = preparedItems;
    if (hasPortalRole(req.user, 'super_admin') && adminFirestore) {
      const accountRefs = preparedItems.map(() => adminFirestore.collection('shared_accounts').doc());
      const adRefs = shouldQueueSharedAds
        ? preparedItems.map(() => adminFirestore.collection('shared_ads').doc())
        : [];
      const counterRef = adminFirestore
        .collection('shared_workspace_counters')
        .doc(SHARED_CLIENT_WORKSPACE_ID);
      let firstAccountNumber = 1;
      const savedAt = Date.now();

      try {
        await adminFirestore.runTransaction(async (transaction: Transaction) => {
          const counterSnapshot = await transaction.get(counterRef);
          const lastAccountNumber = Number(counterSnapshot.get('lastAccountNumber') ?? 0);
          firstAccountNumber = lastAccountNumber + 1;
          transaction.set(
            counterRef,
            {
              lastAccountNumber: lastAccountNumber + preparedItems.length,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          preparedItems.forEach((item, index) => {
            const accountRef = accountRefs[index];
            if (!accountRef) {
              throw new Error('Account storage reference is missing.');
            }
            transaction.set(accountRef, {
              workspaceId: SHARED_CLIENT_WORKSPACE_ID,
              ownerId: req.user!.uid,
              accountNumber: firstAccountNumber + index,
              platform,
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
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
            const adRef = adRefs[index];
            if (adRef) {
              const adDraft = buildAutoQueuedAdDraft({
                accountId: accountRef.id,
                username: item.username,
                accountIndex: firstAccountNumber + index - 1,
                category: typeof adCategory === 'string' ? adCategory : undefined,
                usState: typeof adState === 'string' ? adState : undefined,
                usCity: typeof adCity === 'string' ? adCity : undefined,
              });
              transaction.set(adRef, {
                workspaceId: SHARED_CLIENT_WORKSPACE_ID,
                ownerId: req.user!.uid,
                ...adDraft,
                isDemo: false,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          });
        });
      } catch (error) {
        console.error('Failed to persist shared account records:', error);
        res.status(500).json({ error: 'Unable to save account records to shared storage.' });
        return;
      }

      responseItems = preparedItems.map((item, index) => {
        const accountRef = accountRefs[index];
        if (!accountRef) {
          throw new Error('Account storage reference is missing.');
        }
        return {
          ...item,
          id: accountRef.id,
          accountNumber: firstAccountNumber + index,
          createdAtMs: savedAt + index,
          updatedAtMs: savedAt + index,
        };
      });
    }

    res.json({
      accepted: true,
      mode: 'authorized_setup',
      items: responseItems,
    });
  } catch (error) {
    console.error('Provision preparation error:', error);
    res.status(500).json({ error: 'Failed to prepare authorized account setup.' });
  }
});

app.get('/api/admin/account-defaults', requireAuth, (req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!hasPortalRole(req.user, 'super_admin')) {
    res.status(403).json({ error: 'Super Admin access is required.' });
    return;
  }

  const config = readDefaultAccountProfile();
  if (config.status === 'not-configured') {
    res.status(503).json({
      error: 'Default account credentials are not configured in Render.',
    });
    return;
  }
  if (config.status === 'invalid') {
    res.status(503).json({ error: config.error });
    return;
  }

  res.json(config.profile);
});

app.get('/api/admin/accounts', requireAuth, async (req: AuthRequest, res) => {
  if (!canViewSharedAccounts(req.user)) {
    res.status(403).json({ error: 'This account cannot view shared records.' });
    return;
  }
  if (!adminFirestore) {
    res.status(503).json({
      error: 'Shared account storage is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON in Render.',
    });
    return;
  }

  try {
    const [snapshot, adSnapshot] = await Promise.all([
      adminFirestore
        .collection('shared_accounts')
        .where('workspaceId', '==', SHARED_CLIENT_WORKSPACE_ID)
        .get(),
      adminFirestore
        .collection('shared_ads')
        .where('workspaceId', '==', SHARED_CLIENT_WORKSPACE_ID)
        .get(),
    ]);
    const accounts = snapshot.docs
      .map((accountDoc: QueryDocumentSnapshot) => {
        const data = accountDoc.data();
        return {
          id: accountDoc.id,
          ownerId: String(data['ownerId'] ?? 'shared'),
          accountNumber: Number(data['accountNumber'] ?? 0),
          platform: String(data['platform'] ?? 'MegaPersonals + Gmail'),
          username: String(data['username'] ?? ''),
          gmailAddress: String(data['gmailAddress'] ?? ''),
          gmailPasswordEncrypted: '',
          megaEmail: String(data['megaEmail'] ?? ''),
          megaPasswordEncrypted: '',
          associatedIp: String(data['associatedIp'] ?? ''),
          generatedToken: String(data['generatedToken'] ?? ''),
          tokenBalance: Number(data['tokenBalance'] ?? 0),
          accountStatus: String(data['accountStatus'] ?? 'Pending'),
          verificationStatus: String(data['verificationStatus'] ?? 'Pending Verification'),
          isDemo: Boolean(data['isDemo']),
          notes: String(data['notes'] ?? ''),
          createdAtMs: timestampToMillis(data['createdAt']),
          updatedAtMs: timestampToMillis(data['updatedAt']),
        };
      })
      .sort(
        (a: { accountNumber: number }, b: { accountNumber: number }) =>
          a.accountNumber - b.accountNumber,
      );
    const ads = adSnapshot.docs.map((adDoc: QueryDocumentSnapshot) => {
      const data = adDoc.data();
      const draftStatus = data['draftStatus'] === 'Ready' ? 'Ready' : 'Draft';
      const publishingStatus =
        data['publishingStatus'] === 'Manual Workflow Pending' ||
        data['publishingStatus'] === 'Published Manually' ||
        data['publishingStatus'] === 'Archived'
          ? data['publishingStatus']
          : 'Not Published';
      return {
        id: adDoc.id,
        ownerId: String(data['ownerId'] ?? 'shared'),
        accountId: String(data['accountId'] ?? ''),
        title: String(data['title'] ?? ''),
        description: String(data['description'] ?? ''),
        category: String(data['category'] ?? 'Women Seeking Men'),
        usState: String(data['usState'] ?? ''),
        usCity: String(data['usCity'] ?? ''),
        draftStatus,
        publishingStatus,
        isDemo: Boolean(data['isDemo']),
        createdAtMs: timestampToMillis(data['createdAt']),
        updatedAtMs: timestampToMillis(data['updatedAt']),
      };
    });
    res.json({ accounts, ads });
  } catch (error) {
    console.error('Failed to load shared accounts:', error);
    res.status(500).json({ error: 'Unable to load saved accounts.' });
  }
});

app.patch('/api/admin/accounts/:accountId', requireAuth, async (req: AuthRequest, res) => {
  if (!hasPortalRole(req.user, 'super_admin')) {
    res.status(403).json({ error: 'Only the Super Admin can modify shared accounts.' });
    return;
  }
  if (!adminFirestore) {
    res.status(503).json({
      error: 'Shared account storage is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON in Render.',
    });
    return;
  }

  const accountId = String(req.params['accountId'] ?? '');
  if (!accountId || accountId.length > 128 || accountId.includes('/')) {
    res.status(400).json({ error: 'Invalid account id.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const updates: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  const allowedPlatforms = ['MegaPersonals + Gmail', 'MegaPersonals Only', 'Gmail Authorized Sync'];
  const allowedAccountStatuses = ['Active', 'Pending', 'Paused', 'Failed', 'Disabled'];
  const allowedVerificationStatuses = [
    'Verified',
    'Pending Verification',
    'Manual Check Required',
    'Unverified',
  ];

  if (body['platform'] !== undefined) {
    if (typeof body['platform'] !== 'string' || !allowedPlatforms.includes(body['platform'])) {
      res.status(400).json({ error: 'Invalid platform.' });
      return;
    }
    updates['platform'] = body['platform'];
  }
  if (body['username'] !== undefined) {
    if (typeof body['username'] !== 'string' || body['username'].trim().length < 2) {
      res.status(400).json({ error: 'Username must be at least 2 characters.' });
      return;
    }
    updates['username'] = body['username'].trim().slice(0, 120);
  }
  if (body['gmailAddress'] !== undefined) {
    if (!isValidEmail(body['gmailAddress'])) {
      res.status(400).json({ error: 'Enter a valid Gmail address.' });
      return;
    }
    updates['gmailAddress'] = body['gmailAddress'].trim();
  }
  if (body['megaEmail'] !== undefined) {
    if (!isValidEmail(body['megaEmail'])) {
      res.status(400).json({ error: 'Enter a valid MegaPersonals email address.' });
      return;
    }
    updates['megaEmail'] = body['megaEmail'].trim();
  }
  if (body['associatedIp'] !== undefined) {
    if (
      typeof body['associatedIp'] !== 'string' ||
      !isValidIpOrProxyAddress(body['associatedIp'])
    ) {
      res.status(400).json({
        error: 'Enter an IPv4/IPv6 address or proxy address with a port. Do not include proxy credentials.',
      });
      return;
    }
    updates['associatedIp'] = body['associatedIp'].trim().slice(0, 64);
  }
  if (body['generatedToken'] !== undefined) {
    if (typeof body['generatedToken'] !== 'string') {
      res.status(400).json({ error: 'Invalid token reference.' });
      return;
    }
    updates['generatedToken'] = body['generatedToken'].trim().slice(0, 120);
  }
  if (body['tokenBalance'] !== undefined) {
    if (
      typeof body['tokenBalance'] !== 'number' ||
      !Number.isInteger(body['tokenBalance']) ||
      body['tokenBalance'] < 0 ||
      body['tokenBalance'] > 1000000
    ) {
      res.status(400).json({ error: 'Token balance must be an integer between 0 and 1000000.' });
      return;
    }
    updates['tokenBalance'] = body['tokenBalance'];
  }
  if (body['accountStatus'] !== undefined) {
    if (typeof body['accountStatus'] !== 'string' || !allowedAccountStatuses.includes(body['accountStatus'])) {
      res.status(400).json({ error: 'Invalid account status.' });
      return;
    }
    updates['accountStatus'] = body['accountStatus'];
  }
  if (body['verificationStatus'] !== undefined) {
    if (
      typeof body['verificationStatus'] !== 'string' ||
      !allowedVerificationStatuses.includes(body['verificationStatus'])
    ) {
      res.status(400).json({ error: 'Invalid verification status.' });
      return;
    }
    updates['verificationStatus'] = body['verificationStatus'];
  }
  if (body['notes'] !== undefined) {
    if (typeof body['notes'] !== 'string') {
      res.status(400).json({ error: 'Invalid account notes.' });
      return;
    }
    updates['notes'] = body['notes'].slice(0, 500);
  }
  for (const [field, encryptedField] of [
    ['newGmailPassword', 'gmailPasswordEncrypted'],
    ['newMegaPassword', 'megaPasswordEncrypted'],
  ] as const) {
    const password = body[field];
    if (password === undefined || password === '') continue;
    if (typeof password !== 'string' || password.length < 4 || password.length > 200) {
      res.status(400).json({ error: 'Passwords must be between 4 and 200 characters.' });
      return;
    }
    updates[encryptedField] = encryptCredential(password);
  }

  try {
    const accountRef = adminFirestore.collection('shared_accounts').doc(accountId);
    const accountSnapshot = await accountRef.get();
    if (!accountSnapshot.exists || accountSnapshot.get('workspaceId') !== SHARED_CLIENT_WORKSPACE_ID) {
      res.status(404).json({ error: 'Saved account not found.' });
      return;
    }
    await accountRef.update(updates);
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to update shared account:', error);
    res.status(500).json({ error: 'Unable to update saved account.' });
  }
});

app.delete('/api/admin/accounts/:accountId', requireAuth, async (req: AuthRequest, res) => {
  if (!hasPortalRole(req.user, 'super_admin')) {
    res.status(403).json({ error: 'Only the Super Admin can delete shared accounts.' });
    return;
  }
  if (!adminFirestore) {
    res.status(503).json({
      error: 'Shared account storage is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON in Render.',
    });
    return;
  }
  const accountId = String(req.params['accountId'] ?? '');
  if (!accountId || accountId.length > 128 || accountId.includes('/')) {
    res.status(400).json({ error: 'Invalid account id.' });
    return;
  }
  try {
    const accountRef = adminFirestore.collection('shared_accounts').doc(accountId);
    const accountSnapshot = await accountRef.get();
    if (!accountSnapshot.exists || accountSnapshot.get('workspaceId') !== SHARED_CLIENT_WORKSPACE_ID) {
      res.status(404).json({ error: 'Saved account not found.' });
      return;
    }
    await accountRef.delete();
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete shared account:', error);
    res.status(500).json({ error: 'Unable to delete saved account.' });
  }
});

app.post('/api/admin/accounts/:accountId/credentials', requireAuth, async (req: AuthRequest, res) => {
  if (!canViewSharedAccounts(req.user)) {
    res.status(403).json({ error: 'This account cannot reveal shared credentials.' });
    return;
  }
  if (!adminFirestore) {
    res.status(503).json({
      error: 'Shared account storage is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON in Render.',
    });
    return;
  }

  const accountId = String(req.params['accountId'] ?? '');
  if (!accountId || accountId.length > 128 || accountId.includes('/')) {
    res.status(400).json({ error: 'Invalid account id.' });
    return;
  }

  try {
    const accountSnapshot = await adminFirestore.collection('shared_accounts').doc(accountId).get();
    const data = accountSnapshot.data();
    if (!accountSnapshot.exists || data?.['workspaceId'] !== SHARED_CLIENT_WORKSPACE_ID) {
      res.status(404).json({ error: 'Saved account not found.' });
      return;
    }
    const gmailPasswordEncrypted = String(data['gmailPasswordEncrypted'] ?? '');
    const megaPasswordEncrypted = String(data['megaPasswordEncrypted'] ?? '');
    if (
      !isEncryptedPayload(gmailPasswordEncrypted) ||
      !isEncryptedPayload(megaPasswordEncrypted)
    ) {
      res.status(422).json({ error: 'Saved account credentials are incomplete.' });
      return;
    }
    res.json({
      gmailPassword: decryptCredential(gmailPasswordEncrypted),
      megaPassword: decryptCredential(megaPasswordEncrypted),
    });
  } catch (error) {
    if (isDecryptAuthError(error)) {
      res.status(422).json({ error: 'Saved credentials cannot be decrypted with the current key.' });
      return;
    }
    console.error('Failed to reveal shared account credentials:', error);
    res.status(500).json({ error: 'Unable to reveal account credentials.' });
  }
});

function parseInteractionAction(body: unknown): BrowserInteractionAction | null {
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;
  const type = raw['type'];

  if (type === 'click') {
    const x = Number(raw['x']);
    const y = Number(raw['y']);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { type: 'click', x, y };
  }
  if (type === 'type') {
    if (typeof raw['text'] !== 'string' || raw['text'].length === 0 || raw['text'].length > 200) {
      return null;
    }
    return { type: 'type', text: raw['text'], submit: Boolean(raw['submit']) };
  }
  if (type === 'key') {
    const allowedKeys = ['Enter', 'Tab', 'Backspace', 'Escape', 'ArrowDown', 'ArrowUp'] as const;
    if (typeof raw['key'] !== 'string' || !allowedKeys.includes(raw['key'] as (typeof allowedKeys)[number])) {
      return null;
    }
    return { type: 'key', key: raw['key'] as (typeof allowedKeys)[number] };
  }
  if (type === 'scroll') {
    const deltaY = Number(raw['deltaY']);
    if (!Number.isFinite(deltaY)) return null;
    return { type: 'scroll', deltaY };
  }
  if (type === 'navigate') {
    const target = raw['target'];
    if (
      target !== 'login' &&
      target !== 'home' &&
      target !== 'posts' &&
      target !== 'postAdd' &&
      target !== 'back'
    ) {
      return null;
    }
    return { type: 'navigate', target };
  }
  if (type === 'fillCredentials') {
    if (!isValidEmail(raw['email'])) return null;
    let password: string | undefined;
    if (typeof raw['megaPasswordEncrypted'] === 'string' && isEncryptedPayload(raw['megaPasswordEncrypted'])) {
      try {
        password = decryptCredential(raw['megaPasswordEncrypted']);
      } catch {
        password = undefined;
      }
    } else if (typeof raw['password'] === 'string' && raw['password'].length > 0 && raw['password'].length <= 200) {
      password = raw['password'];
    }
    return { type: 'fillCredentials', email: raw['email'], password };
  }
  if (type === 'fillAd') {
    if (
      typeof raw['title'] !== 'string' ||
      raw['title'].trim().length < 2 ||
      typeof raw['description'] !== 'string' ||
      raw['description'].trim().length < 2
    ) {
      return null;
    }
    return {
      type: 'fillAd',
      title: raw['title'].trim().slice(0, 140),
      description: raw['description'].trim().slice(0, 2000),
      locationLabel: typeof raw['locationLabel'] === 'string' ? raw['locationLabel'].slice(0, 120) : undefined,
    };
  }
  return null;
}

app.post('/api/browser/open', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (rejectClientViewer(req, res)) return;
    const uid = req.user!.uid;
    const { accountId, megaEmail, megaPasswordEncrypted, timeoutSec } = req.body as {
      accountId?: unknown;
      megaEmail?: unknown;
      megaPasswordEncrypted?: unknown;
      timeoutSec?: unknown;
    };
    if (typeof accountId !== 'string' || !accountId.trim()) {
      res.status(400).json({ error: 'accountId is required.' });
      return;
    }
    const safeAccountId = accountId.trim();
    if (safeAccountId.length > 128 || safeAccountId.includes('/')) {
      res.status(400).json({ error: 'Invalid account id.' });
      return;
    }

    let resolvedMegaEmail = megaEmail;
    let resolvedMegaPasswordEncrypted = megaPasswordEncrypted;
    if (hasPortalRole(req.user, 'super_admin')) {
      if (!adminFirestore) {
        res.status(503).json({
          error: 'Shared account storage is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON in Render.',
        });
        return;
      }
      const accountSnapshot = await adminFirestore
        .collection('shared_accounts')
        .doc(safeAccountId)
        .get();
      const accountData = accountSnapshot.data();
      if (!accountSnapshot.exists || accountData?.['workspaceId'] !== SHARED_CLIENT_WORKSPACE_ID) {
        res.status(404).json({ error: 'Shared account not found.' });
        return;
      }
      resolvedMegaEmail = accountData['megaEmail'];
      resolvedMegaPasswordEncrypted = accountData['megaPasswordEncrypted'];
    }

    if (!isValidEmail(resolvedMegaEmail)) {
      res.status(400).json({ error: 'Valid account email is required.' });
      return;
    }

    let megaPassword: string | undefined;
    if (
      typeof resolvedMegaPasswordEncrypted === 'string' &&
      isEncryptedPayload(resolvedMegaPasswordEncrypted)
    ) {
      try {
        megaPassword = decryptCredential(resolvedMegaPasswordEncrypted);
      } catch {
        megaPassword = undefined;
      }
    }

    const session = await browserManager.openSession({
      ownerId: uid,
      accountId: safeAccountId,
      megaEmail: resolvedMegaEmail,
      megaPassword,
      timeoutSec: typeof timeoutSec === 'number' ? timeoutSec : 25,
    });
    res.json({ session });
  } catch (error) {
    console.error('Failed to open isolated browser session:', error);
    res.status(500).json({ error: 'Unable to start isolated Playwright browser session.' });
  }
});

app.post('/api/browser/interact/:sessionId', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (rejectClientViewer(req, res)) return;
    const uid = req.user!.uid;
    const sessionId = String(req.params['sessionId'] ?? '');
    const action = parseInteractionAction(req.body);
    if (!action) {
      res.status(400).json({ error: 'Invalid browser interaction payload.' });
      return;
    }
    const session = await browserManager.interactSession(sessionId, uid, action);
    if (!session) {
      res.status(404).json({ error: 'Browser session not found or unauthorized.' });
      return;
    }
    res.json({ session });
  } catch (error) {
    console.error('Failed to interact with browser session:', error);
    res.status(500).json({ error: 'Unable to send interaction to browser session.' });
  }
});

app.get('/api/browser/session/:sessionId', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (rejectClientViewer(req, res)) return;
    const uid = req.user!.uid;
    const sessionId = String(req.params['sessionId'] ?? '');
    const session = await browserManager.refreshSession(sessionId, uid);
    if (!session) {
      res.status(404).json({ error: 'Browser session not found or unauthorized.' });
      return;
    }
    res.json({ session });
  } catch (error) {
    console.error('Failed to inspect browser session:', error);
    res.status(500).json({ error: 'Unable to inspect browser session.' });
  }
});

app.post('/api/browser/close/:sessionId', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (rejectClientViewer(req, res)) return;
    const uid = req.user!.uid;
    const sessionId = String(req.params['sessionId'] ?? '');
    const session = await browserManager.closeSession(sessionId, uid);
    if (!session) {
      res.status(404).json({ error: 'Browser session not found or already closed.' });
      return;
    }
    res.json({ session });
  } catch (error) {
    console.error('Failed to close browser session:', error);
    res.status(500).json({ error: 'Unable to close browser session.' });
  }
});

app.post('/api/demo/browser-open', async (req, res) => {
  try {
    const { accountId, megaEmail, megaPassword } = req.body as {
      accountId?: unknown;
      megaEmail?: unknown;
      megaPassword?: unknown;
    };
    if (typeof accountId !== 'string' || !accountId.startsWith('demo-')) {
      res.status(403).json({ error: 'Demo browser launcher is restricted to DEMO records only.' });
      return;
    }
    if (!isValidEmail(megaEmail)) {
      res.status(400).json({ error: 'Valid demo email is required.' });
      return;
    }
    const resolvedPassword =
      typeof megaPassword === 'string' && megaPassword.length > 0 && megaPassword.length <= 200
        ? megaPassword
        : undefined;
    const session = await browserManager.openSession({
      ownerId: 'demo-preview',
      accountId,
      megaEmail,
      megaPassword: resolvedPassword,
      timeoutSec: 20,
    });
    res.json({ session });
  } catch (error) {
    console.error('Demo browser open failed:', error);
    res.status(500).json({ error: 'Unable to launch demo Playwright browser session.' });
  }
});

app.post('/api/demo/browser-interact/:sessionId', async (req, res) => {
  try {
    const sessionId = String(req.params['sessionId'] ?? '');
    const action = parseInteractionAction(req.body);
    if (!action) {
      res.status(400).json({ error: 'Invalid demo browser interaction payload.' });
      return;
    }
    const session = await browserManager.interactSession(sessionId, 'demo-preview', action);
    if (!session) {
      res.status(404).json({ error: 'Demo browser session not found.' });
      return;
    }
    res.json({ session });
  } catch (error) {
    console.error('Demo browser interaction failed:', error);
    res.status(500).json({ error: 'Unable to interact with demo browser session.' });
  }
});

app.get('/api/demo/browser-session/:sessionId', async (req, res) => {
  try {
    const sessionId = String(req.params['sessionId'] ?? '');
    const session = await browserManager.refreshSession(sessionId, 'demo-preview');
    if (!session) {
      res.status(404).json({ error: 'Demo browser session not found.' });
      return;
    }
    res.json({ session });
  } catch (error) {
    console.error('Demo browser refresh failed:', error);
    res.status(500).json({ error: 'Unable to refresh demo browser session.' });
  }
});

app.post('/api/demo/browser-close/:sessionId', async (req, res) => {
  try {
    const sessionId = String(req.params['sessionId'] ?? '');
    const session = await browserManager.closeSession(sessionId, 'demo-preview');
    if (!session) {
      res.status(404).json({ error: 'Demo browser session not found.' });
      return;
    }
    res.json({ session });
  } catch (error) {
    console.error('Demo browser close failed:', error);
    res.status(500).json({ error: 'Unable to close demo browser session.' });
  }
});

async function startServer() {
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`MegaPersonals Automation server listening on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = async () => {
    await browserManager.shutdownAll();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
