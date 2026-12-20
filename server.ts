import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { requireAuth, type AuthRequest } from './src/server/authMiddleware.ts';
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
} from './src/server/adminAuth.ts';
import {
  decryptCredential,
  encryptCredential,
  isDecryptAuthError,
  isEncryptedPayload,
} from './src/server/crypto.ts';
import { browserManager, type BrowserInteractionAction } from './src/server/browserManager.ts';
import {
  buildDemoEmailAddress,
  MAX_PROVISION_QUANTITY,
} from './src/utils/accountLogic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'megapersonals-automation-manager' });
});

app.get('/api/auth/admin/status', (_req, res) => {
  const status = getAdminAuthStatus();
  res.json({
    needsSetup: status.needsSetup,
    usernameHint: status.usernameHint,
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
    if (result.status === 401) {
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

app.post('/api/provision/prepare', requireAuth, (req: AuthRequest, res) => {
  try {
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
    } = req.body as Record<string, unknown>;

    const allowedPlatforms = ['MegaPersonals + Gmail', 'MegaPersonals Only', 'Gmail Authorized Sync'];
    if (typeof platform !== 'string' || !allowedPlatforms.includes(platform)) {
      res.status(400).json({ error: 'Invalid platform selection.' });
      return;
    }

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
      typeof associatedIp === 'string' && associatedIp.trim().length >= 7
        ? associatedIp.trim().slice(0, 64)
        : '198.51.100.10';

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

    res.json({
      accepted: true,
      mode: 'authorized_setup',
      items: preparedItems,
    });
  } catch (error) {
    console.error('Provision preparation error:', error);
    res.status(500).json({ error: 'Failed to prepare authorized account setup.' });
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
    if (!isValidEmail(megaEmail)) {
      res.status(400).json({ error: 'Valid account email is required.' });
      return;
    }

    let megaPassword: string | undefined;
    if (typeof megaPasswordEncrypted === 'string' && isEncryptedPayload(megaPasswordEncrypted)) {
      try {
        megaPassword = decryptCredential(megaPasswordEncrypted);
      } catch {
        megaPassword = undefined;
      }
    }

    const session = await browserManager.openSession({
      ownerId: uid,
      accountId: accountId.trim(),
      megaEmail,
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
