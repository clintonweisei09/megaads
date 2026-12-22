import test from 'node:test';
import assert from 'node:assert/strict';
import { readDefaultAccountProfile } from './defaultAccountProfile.ts';

test('default account profile is optional when no Render values are configured', () => {
  assert.deepEqual(readDefaultAccountProfile({}), { status: 'not-configured' });
});

test('default account profile loads a complete Render configuration', () => {
  assert.deepEqual(
    readDefaultAccountProfile({
      DEFAULT_ACCOUNT_USERNAME: 'Example User',
      DEFAULT_ACCOUNT_EMAIL: 'example@gmail.com',
      DEFAULT_ACCOUNT_PASSWORD: 'ExamplePass1!',
    }),
    {
      status: 'configured',
      profile: {
        username: 'Example User',
        email: 'example@gmail.com',
        password: 'ExamplePass1!',
      },
    },
  );
});

test('default account profile rejects partial or invalid configuration', () => {
  assert.equal(
    readDefaultAccountProfile({
      DEFAULT_ACCOUNT_USERNAME: 'Example User',
    }).status,
    'invalid',
  );
  assert.equal(
    readDefaultAccountProfile({
      DEFAULT_ACCOUNT_USERNAME: 'Example User',
      DEFAULT_ACCOUNT_EMAIL: 'not-an-email',
      DEFAULT_ACCOUNT_PASSWORD: 'ExamplePass1!',
    }).status,
    'invalid',
  );
});
