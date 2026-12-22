import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const STORE_FILENAME = '.super-admin-auth.json';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 10;

export interface AdminHashRecord {
  username: string;
  passwordHashes: string[];
  updatedAt: string;
}

export interface AdminSessionPayload {
  sub: string;
  username: string;
  role: 'super_admin' | 'client_viewer';
  jti: string;
  iat: number;
  exp: number;
}

let inMemorySigningSecret: Buffer | null = null;
let inMemoryRecord: AdminHashRecord | null = null;
const revokedTokenIds = new Map<string, number>();
const failedAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

function resolveSigningSecret(): Buffer {
  const envSecret = process.env['ADMIN_SESSION_SECRET']?.trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }
  if (!inMemorySigningSecret) {
    inMemorySigningSecret = crypto.randomBytes(32);
  }
  return inMemorySigningSecret;
}

export function resolveStorePath(baseDir: string = process.cwd()): string {
  return path.join(baseDir, STORE_FILENAME);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  if (!password || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function safeEqualText(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function readEnvAdminConfig(): {
  username: string;
  passwords: string[];
  hasEnvPasswords: boolean;
} {
  const username = process.env['SUPER_ADMIN_USERNAME']?.trim() || 'Root';
  const listRaw = process.env['SUPER_ADMIN_PASSWORDS']?.trim() || '';
  const singleRaw = process.env['SUPER_ADMIN_PASSWORD']?.trim() || '';
  const passwords = [
    ...listRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0),
    ...(singleRaw ? [singleRaw] : []),
  ];
  return {
    username,
    passwords: Array.from(new Set(passwords)),
    hasEnvPasswords: passwords.length > 0,
  };
}

function loadClaimedRecord(storePath: string = resolveStorePath()): AdminHashRecord | null {
  try {
    if (fs.existsSync(storePath)) {
      const raw = fs.readFileSync(storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AdminHashRecord>;
      if (
        typeof parsed.username === 'string' &&
        parsed.username.trim().length > 0 &&
        Array.isArray(parsed.passwordHashes) &&
        parsed.passwordHashes.length > 0 &&
        parsed.passwordHashes.every((h) => typeof h === 'string' && h.startsWith('scrypt:'))
      ) {
        return {
          username: parsed.username.trim(),
          passwordHashes: parsed.passwordHashes,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
      }
      return null;
    }
  } catch {
    // Fall through to memory-only fallback if filesystem is unreadable
  }
  if (inMemoryRecord && storePath === resolveStorePath()) {
    return inMemoryRecord;
  }
  return null;
}

function saveClaimedRecord(record: AdminHashRecord, storePath: string = resolveStorePath()): void {
  try {
    fs.writeFileSync(storePath, JSON.stringify(record, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      fs.chmodSync(storePath, 0o600);
    } catch {
      // Ignore chmod error on platforms without POSIX modes
    }
    if (storePath === resolveStorePath()) {
      inMemoryRecord = null;
    }
  } catch {
    // Keep in-memory record only when filesystem is read-only
    if (storePath === resolveStorePath()) {
      inMemoryRecord = record;
    }
  }
}

export function getAdminAuthStatus(storePath: string = resolveStorePath()): {
  needsSetup: boolean;
  usernameHint: string;
  source: 'env' | 'setup' | 'unconfigured';
} {
  const env = readEnvAdminConfig();
  if (env.hasEnvPasswords) {
    return { needsSetup: false, usernameHint: env.username, source: 'env' };
  }
  const claimed = loadClaimedRecord(storePath);
  if (claimed) {
    return { needsSetup: false, usernameHint: claimed.username, source: 'setup' };
  }
  return { needsSetup: true, usernameHint: env.username, source: 'unconfigured' };
}

export function claimInitialAdminCredentials(
  input: { username: string; password: string; backupPassword?: string },
  storePath: string = resolveStorePath(),
): { ok: true; record: AdminHashRecord } | { ok: false; status: number; error: string } {
  const status = getAdminAuthStatus(storePath);
  if (!status.needsSetup) {
    return {
      ok: false,
      status: 409,
      error: 'Super Admin credentials are already configured.',
    };
  }

  const username = input.username.trim();
  if (username.length < 2 || username.length > 64) {
    return { ok: false, status: 400, error: 'Username must be between 2 and 64 characters.' };
  }
  if (!input.password || input.password.length < 6 || input.password.length > 128) {
    return { ok: false, status: 400, error: 'Primary password must be between 6 and 128 characters.' };
  }

  const passwordHashes = [hashPassword(input.password)];
  const backup = input.backupPassword?.trim() || '';
  if (backup.length > 0) {
    if (backup.length < 6 || backup.length > 128) {
      return { ok: false, status: 400, error: 'Backup password must be between 6 and 128 characters.' };
    }
    if (backup !== input.password) {
      passwordHashes.push(hashPassword(backup));
    }
  }

  const record: AdminHashRecord = {
    username,
    passwordHashes,
    updatedAt: new Date().toISOString(),
  };
  saveClaimedRecord(record, storePath);
  return { ok: true, record };
}

export function verifyAdminCredentials(
  usernameInput: string,
  passwordInput: string,
  storePath: string = resolveStorePath(),
): { ok: true; username: string } | { ok: false; status: number; error: string } {
  const username = usernameInput.trim();
  if (!username || !passwordInput) {
    return { ok: false, status: 400, error: 'Username and password are required.' };
  }

  const env = readEnvAdminConfig();
  if (env.hasEnvPasswords) {
    const userMatch = safeEqualText(username, env.username);
    let passMatch = false;
    for (const candidate of env.passwords) {
      if (safeEqualText(passwordInput, candidate)) {
        passMatch = true;
      }
    }
    if (userMatch && passMatch) {
      return { ok: true, username: env.username };
    }
    return { ok: false, status: 401, error: 'Invalid Super Admin username or password.' };
  }

  const claimed = loadClaimedRecord(storePath);
  if (!claimed) {
    return {
      ok: false,
      status: 409,
      error: 'Super Admin login is not initialized yet. Complete first-time setup.',
    };
  }

  const userMatch = safeEqualText(username, claimed.username);
  let passMatch = false;
  for (const hash of claimed.passwordHashes) {
    if (verifyPasswordHash(passwordInput, hash)) {
      passMatch = true;
    }
  }
  if (userMatch && passMatch) {
    return { ok: true, username: claimed.username };
  }
  return { ok: false, status: 401, error: 'Invalid Super Admin username or password.' };
}

export function verifyClientViewerCredentials(
  usernameInput: string,
  passwordInput: string,
): { ok: true; username: string } | { ok: false } {
  const expectedUsername = process.env['CLIENT_VIEWER_USERNAME']?.trim();
  const expectedPassword = process.env['CLIENT_VIEWER_PASSWORD'];
  if (!expectedUsername || !expectedPassword || !usernameInput || !passwordInput) {
    return { ok: false };
  }
  if (
    safeEqualText(usernameInput.trim(), expectedUsername) &&
    safeEqualText(passwordInput, expectedPassword)
  ) {
    return { ok: true, username: expectedUsername };
  }
  return { ok: false };
}

export function createAdminSessionToken(
  username: string,
  ttlMs: number = SESSION_TTL_MS,
  role: AdminSessionPayload['role'] = 'super_admin',
): { token: string; payload: AdminSessionPayload } {
  const now = Date.now();
  const payload: AdminSessionPayload = {
    sub: `${role === 'super_admin' ? 'super-admin' : 'client-viewer'}:${username.toLowerCase()}`,
    username,
    role,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', resolveSigningSecret())
    .update(encoded, 'utf8')
    .digest('base64url');
  return { token: `sa1.${encoded}.${sig}`, payload };
}

export function verifyAdminSessionToken(token: string): AdminSessionPayload | null {
  if (!token || typeof token !== 'string' || !token.startsWith('sa1.')) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', resolveSigningSecret())
      .update(encoded, 'utf8')
      .digest('base64url');
    if (!safeEqualText(sig, expectedSig)) return null;

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<AdminSessionPayload>;
    if (
      (payload.role !== 'super_admin' && payload.role !== 'client_viewer') ||
      typeof payload.sub !== 'string' ||
      typeof payload.username !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }

    const now = Date.now();
    if (now >= payload.exp) return null;

    const revokedAt = revokedTokenIds.get(payload.jti);
    if (revokedAt !== undefined) return null;

    return payload as AdminSessionPayload;
  } catch {
    return null;
  }
}

export function revokeAdminSessionToken(token: string): void {
  const payload = verifyAdminSessionToken(token);
  if (!payload) return;
  revokedTokenIds.set(payload.jti, payload.exp);
  const now = Date.now();
  for (const [id, exp] of revokedTokenIds.entries()) {
    if (exp <= now) revokedTokenIds.delete(id);
  }
}

export function checkLoginRateLimit(ipKey: string, now: number = Date.now()): { allowed: boolean; retryAfterSec: number } {
  const entry = failedAttemptsByIp.get(ipKey);
  if (!entry || now >= entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= RATE_LIMIT_MAX_FAILURES) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ipKey: string, now: number = Date.now()): void {
  const entry = failedAttemptsByIp.get(ipKey);
  if (!entry || now >= entry.resetAt) {
    failedAttemptsByIp.set(ipKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailures(ipKey: string): void {
  failedAttemptsByIp.delete(ipKey);
}
