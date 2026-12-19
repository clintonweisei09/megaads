import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  decryptCredential,
  encryptCredential,
  isDecryptAuthError,
  isEncryptedPayload,
  loadOrCreatePersistentKey,
} from './crypto';

test('AES-256-GCM encryptCredential and decryptCredential round-trip accurately', () => {
  const key = crypto.randomBytes(32);
  const secret = 'Sup3rS3cret!MegaPass#2026';
  const encrypted = encryptCredential(secret, key);

  assert.equal(isEncryptedPayload(encrypted), true);
  assert.notEqual(encrypted, secret);
  assert.equal(decryptCredential(encrypted, key), secret);
});

test('decryptCredential rejects tampered ciphertext or wrong key', () => {
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);
  const encrypted = encryptCredential('MyPassword123', keyA);

  assert.throws(() => decryptCredential(encrypted, keyB));
  assert.throws(() => decryptCredential(`${encrypted}tamper`, keyA));
});

test('isDecryptAuthError identifies key mismatch and malformed payload errors only', () => {
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);
  const encrypted = encryptCredential('MyPassword123', keyA);

  try {
    decryptCredential(encrypted, keyB);
    assert.fail('Expected decryptCredential to throw');
  } catch (err) {
    assert.equal(isDecryptAuthError(err), true);
  }
  assert.equal(isDecryptAuthError(new Error('Invalid encrypted credential format.')), true);
  assert.equal(isDecryptAuthError(new Error('Malformed encrypted credential payload.')), true);
  assert.equal(isDecryptAuthError(new Error('Database connection timeout')), false);
});

test('loadOrCreatePersistentKey returns the exact same key across reloads', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-crypto-test-'));
  try {
    const keyPath = path.join(tmpDir, '.encryption-key');
    const firstKey = loadOrCreatePersistentKey(keyPath);
    const encrypted = encryptCredential('PermanentGmailPass!', firstKey);

    const reloadedKey = loadOrCreatePersistentKey(keyPath);
    assert.deepEqual(reloadedKey, firstKey);
    assert.equal(decryptCredential(encrypted, reloadedKey), 'PermanentGmailPass!');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
