import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const PREFIX = 'enc:v1:';
const KEY_FILE_NAME = '.encryption-key';

let cachedFallbackKey: Buffer | null = null;

export function resolveKeyFilePath(baseDir: string = process.cwd()): string {
  return path.join(baseDir, KEY_FILE_NAME);
}

export function loadOrCreatePersistentKey(filePath: string = resolveKeyFilePath()): Buffer {
  try {
    if (fs.existsSync(filePath)) {
      const stored = fs.readFileSync(filePath, 'utf8').trim();
      if (/^[0-9a-fA-F]{64}$/.test(stored)) {
        return Buffer.from(stored, 'hex');
      }
    }
  } catch {
    // Fall through to generate a fresh key if file is unreadable
  }

  const generated = crypto.randomBytes(32);
  try {
    fs.writeFileSync(filePath, `${generated.toString('hex')}\n`, { mode: 0o600, encoding: 'utf8' });
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // Ignore chmod errors on filesystems that don't support POSIX modes
    }
  } catch {
    // Keep in-memory key if filesystem is read-only
  }
  return generated;
}

function resolveEncryptionKey(): Buffer {
  const raw = process.env['CREDENTIAL_ENCRYPTION_KEY']?.trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  if (!cachedFallbackKey) {
    cachedFallbackKey = loadOrCreatePersistentKey();
  }
  return cachedFallbackKey;
}

export function isEncryptedPayload(value: string): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptCredential(plaintext: string, overrideKey?: Buffer): string {
  if (!plaintext) {
    throw new Error('Credential value cannot be empty.');
  }
  const key = overrideKey ?? resolveEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptCredential(payload: string, overrideKey?: Buffer): string {
  if (!isEncryptedPayload(payload)) {
    throw new Error('Invalid encrypted credential format.');
  }
  const body = payload.slice(PREFIX.length);
  const parts = body.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted credential payload.');
  }
  const [ivB64, tagB64, cipherB64] = parts;
  const key = overrideKey ?? resolveEncryptionKey();
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(cipherB64, 'base64url');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function isDecryptAuthError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('unsupported state or unable to authenticate data') ||
    msg.includes('invalid encrypted credential format') ||
    msg.includes('malformed encrypted credential payload')
  );
}

