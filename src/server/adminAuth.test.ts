import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  checkLoginRateLimit,
  claimInitialAdminCredentials,
  clearLoginFailures,
  createAdminSessionToken,
  getAdminAuthStatus,
  hashPassword,
  recordLoginFailure,
  revokeAdminSessionToken,
  verifyAdminCredentials,
  verifyClientViewerCredentials,
  verifyAdminSessionToken,
  verifyPasswordHash,
} from './adminAuth.ts';

test('hashPassword and verifyPasswordHash round-trip and reject wrong passwords', () => {
  const hashed = hashPassword('ExamplePass#1');
  assert.ok(hashed.startsWith('scrypt:'));
  assert.equal(verifyPasswordHash('ExamplePass#1', hashed), true);
  assert.equal(verifyPasswordHash('WrongPass#2', hashed), false);
  assert.equal(verifyPasswordHash('ExamplePass#1', 'bad-format'), false);
});

test('first-run setup hashes primary and backup passwords and locks setup', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-admin-test-'));
  const storePath = path.join(tmpDir, 'admin.json');
  const prevPasswords = process.env['SUPER_ADMIN_PASSWORDS'];
  const prevSingle = process.env['SUPER_ADMIN_PASSWORD'];
  delete process.env['SUPER_ADMIN_PASSWORDS'];
  delete process.env['SUPER_ADMIN_PASSWORD'];

  try {
    assert.equal(getAdminAuthStatus(storePath).needsSetup, true);

    const claimed = claimInitialAdminCredentials(
      { username: 'Root', password: 'TestPrimary#1', backupPassword: 'TestBackup#2' },
      storePath,
    );
    assert.equal(claimed.ok, true);
    assert.equal(getAdminAuthStatus(storePath).needsSetup, false);

    // Ensure plaintext is never persisted
    const storedText = fs.readFileSync(storePath, 'utf8');
    assert.equal(storedText.includes('TestPrimary#1'), false);
    assert.equal(storedText.includes('TestBackup#2'), false);

    // Both primary and backup work
    assert.equal(verifyAdminCredentials('Root', 'TestPrimary#1', storePath).ok, true);
    assert.equal(verifyAdminCredentials('Root', 'TestBackup#2', storePath).ok, true);
    assert.equal(verifyAdminCredentials('Root', 'Invalid#3', storePath).ok, false);
    assert.equal(verifyAdminCredentials('other', 'TestPrimary#1', storePath).ok, false);

    // Second setup attempt is locked
    const secondAttempt = claimInitialAdminCredentials(
      { username: 'Root', password: 'Overwrite#9' },
      storePath,
    );
    assert.equal(secondAttempt.ok, false);
    if (!secondAttempt.ok) assert.equal(secondAttempt.status, 409);

    // Env password overrides claimed hash
    process.env['SUPER_ADMIN_PASSWORDS'] = 'EnvPassA#1,EnvPassB#2';
    assert.equal(verifyAdminCredentials('Root', 'EnvPassB#2', storePath).ok, true);
    assert.equal(verifyAdminCredentials('Root', 'TestPrimary#1', storePath).ok, false);

    // Removing the store file resets setup status cleanly
    delete process.env['SUPER_ADMIN_PASSWORDS'];
    fs.unlinkSync(storePath);
    assert.equal(getAdminAuthStatus(storePath).needsSetup, true);
  } finally {
    if (prevPasswords === undefined) delete process.env['SUPER_ADMIN_PASSWORDS'];
    else process.env['SUPER_ADMIN_PASSWORDS'] = prevPasswords;
    if (prevSingle === undefined) delete process.env['SUPER_ADMIN_PASSWORD'];
    else process.env['SUPER_ADMIN_PASSWORD'] = prevSingle;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createAdminSessionToken verifies, rejects tampering, expires, and revokes', () => {
  const { token, payload } = createAdminSessionToken('Root', 60_000);
  const verified = verifyAdminSessionToken(token);
  assert.ok(verified);
  assert.equal(verified.username, 'Root');
  assert.equal(verified.role, 'super_admin');
  assert.equal(verified.jti, payload.jti);

  assert.equal(verifyAdminSessionToken(`${token}x`), null);
  assert.equal(verifyAdminSessionToken('not-a-token'), null);

  revokeAdminSessionToken(token);
  assert.equal(verifyAdminSessionToken(token), null);

  const expired = createAdminSessionToken('Root', -1000);
  assert.equal(verifyAdminSessionToken(expired.token), null);
});

test('client viewer credentials create a viewer-scoped session only when configured', () => {
  const previousUsername = process.env['CLIENT_VIEWER_USERNAME'];
  const previousPassword = process.env['CLIENT_VIEWER_PASSWORD'];
  process.env['CLIENT_VIEWER_USERNAME'] = 'client-test';
  process.env['CLIENT_VIEWER_PASSWORD'] = 'ViewerPass#1';

  try {
    const verified = verifyClientViewerCredentials('client-test', 'ViewerPass#1');
    assert.deepEqual(verified, { ok: true, username: 'client-test' });
    assert.equal(verifyClientViewerCredentials('client-test', 'wrong').ok, false);

    const session = createAdminSessionToken('client-test', 60_000, 'client_viewer');
    assert.equal(verifyAdminSessionToken(session.token)?.role, 'client_viewer');
  } finally {
    if (previousUsername === undefined) delete process.env['CLIENT_VIEWER_USERNAME'];
    else process.env['CLIENT_VIEWER_USERNAME'] = previousUsername;
    if (previousPassword === undefined) delete process.env['CLIENT_VIEWER_PASSWORD'];
    else process.env['CLIENT_VIEWER_PASSWORD'] = previousPassword;
  }
});

test('login rate limiter blocks repeated failures and clears on success', () => {
  const key = 'test-ip-rate-limit';
  clearLoginFailures(key);
  const base = Date.now();
  for (let i = 0; i < 10; i++) {
    assert.equal(checkLoginRateLimit(key, base).allowed, true);
    recordLoginFailure(key, base);
  }
  assert.equal(checkLoginRateLimit(key, base).allowed, false);
  clearLoginFailures(key);
  assert.equal(checkLoginRateLimit(key, base).allowed, true);
});
