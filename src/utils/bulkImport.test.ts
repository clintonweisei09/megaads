import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAccountsCsv, parseBulkAccountsText } from './bulkImport.ts';

test('parseBulkAccountsText parses colon, comma CSV with header, and pipe formats', () => {
  const input = [
    'username,gmail,gmailPassword,megaEmail,megaPassword,ip',
    'miami_01,miami01@gmail.com,Pass1234!,mega.miami01@gmail.com,MegaPass12!,198.51.100.20',
    'dallas02@gmail.com:Dallas#99',
    'la_03|la03@gmail.com|LaPass#88|203.0.113.15',
    'bad-line',
    'short@gmail.com:123',
    'dallas02@gmail.com:Duplicate#99',
  ].join('\n');

  const res = parseBulkAccountsText(input, { existingEmails: ['existing@gmail.com'] });
  assert.equal(res.valid.length, 3);
  assert.equal(res.invalid.length, 3);

  assert.equal(res.valid[0].username, 'miami_01');
  assert.equal(res.valid[0].associatedIp, '198.51.100.20');
  assert.equal(res.valid[1].gmailAddress, 'dallas02@gmail.com');
  assert.equal(res.valid[1].megaPassword, 'Dallas#99');
  assert.equal(res.valid[2].username, 'la_03');
  assert.equal(res.valid[2].associatedIp, '203.0.113.15');
  assert.ok(res.invalid[2].error?.includes('Duplicate'));
});

test('parseBulkAccountsText skips emails already in workspace and supports quoted CSV', () => {
  const input = '"austin_01","austin01@gmail.com","Pass#1234","austin01@gmail.com","Mega#1234","198.51.100.55"';
  const res = parseBulkAccountsText(input, { existingEmails: ['AUSTIN01@gmail.com'] });
  assert.equal(res.valid.length, 0);
  assert.equal(res.invalid.length, 1);
  assert.ok(res.invalid[0].error?.includes('Duplicate'));
});

test('buildAccountsCsv escapes commas and quotes properly', () => {
  const csv = buildAccountsCsv([
    {
      accountNumber: 1,
      username: 'user,one',
      platform: 'MegaPersonals + Gmail',
      gmailAddress: 'u1@gmail.com',
      megaEmail: 'u1@gmail.com',
      generatedToken: 'MP-UNL-1-INF',
      associatedIp: '198.51.100.1',
      accountStatus: 'Active',
      verificationStatus: 'Verified',
      createdAtMs: 1766048000000,
    },
  ]);
  assert.ok(csv.includes('"user,one"'));
  assert.ok(csv.includes('"MP-UNL-1-INF"'));
});
