import type { DefaultAccountProfile } from '../types.ts';

export type DefaultAccountProfileConfig =
  | { status: 'not-configured' }
  | { status: 'invalid'; error: string }
  | { status: 'configured'; profile: DefaultAccountProfile };

export function readDefaultAccountProfile(
  env: Record<string, string | undefined> = process.env,
): DefaultAccountProfileConfig {
  const username = env['DEFAULT_ACCOUNT_USERNAME']?.trim() ?? '';
  const email = env['DEFAULT_ACCOUNT_EMAIL']?.trim() ?? '';
  const password = env['DEFAULT_ACCOUNT_PASSWORD'] ?? '';

  if (!username && !email && !password) {
    return { status: 'not-configured' };
  }
  if (!username || !email || !password) {
    return {
      status: 'invalid',
      error: 'Set DEFAULT_ACCOUNT_USERNAME, DEFAULT_ACCOUNT_EMAIL, and DEFAULT_ACCOUNT_PASSWORD in Render.',
    };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      status: 'invalid',
      error: 'DEFAULT_ACCOUNT_EMAIL must be a valid email address.',
    };
  }
  if (password.length < 6) {
    return {
      status: 'invalid',
      error: 'DEFAULT_ACCOUNT_PASSWORD must be at least 6 characters.',
    };
  }

  return {
    status: 'configured',
    profile: { username, email, password },
  };
}
