import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDemoEmailAddress,
  computeAccountStats,
  computeReportsSummary,
  filterAndSortAccounts,
  isValidIpOrProxyAddress,
  paginateItems,
  type ProvisionFormInput,
  validateAdvertisementInput,
  validateProvisionInput,
  validateTokenInput,
} from './accountLogic';
import { DEMO_ACCOUNTS, DEMO_ADS, DEMO_TOKENS } from './demoSeed';

test('computeAccountStats counts total, active, pending, and verified accounts accurately', () => {
  const stats = computeAccountStats(DEMO_ACCOUNTS);
  assert.equal(stats.totalAccounts, 4);
  assert.equal(stats.successfulAccounts, 2);
  assert.equal(stats.pendingAccounts, 2);
  assert.equal(stats.verifiedAccounts, 2);
});

test('demo account emails use punctuation-free example.com placeholders', () => {
  for (const account of DEMO_ACCOUNTS) {
    assert.match(account.gmailAddress, /^[a-z0-9]+@example\.com$/);
    assert.match(account.megaEmail, /^[a-z0-9]+@example\.com$/);
  }
  assert.equal(buildDemoEmailAddress('308', 2), 'demooperatormp3082@example.com');
});

test('filterAndSortAccounts filters by search query, username, token, and status', () => {
  const onlyActive = filterAndSortAccounts(DEMO_ACCOUNTS, '', 'Active', 'accountNumber', 'desc');
  assert.equal(onlyActive.length, 2);
  assert.equal(onlyActive[0].accountNumber, 3);
  assert.equal(onlyActive[1].accountNumber, 1);

  const searchIp = filterAndSortAccounts(DEMO_ACCOUNTS, '203.0.113.42', 'All', 'accountNumber', 'asc');
  assert.equal(searchIp.length, 1);
  assert.equal(searchIp[0].id, 'demo-acc-3');

  const searchUsername = filterAndSortAccounts(DEMO_ACCOUNTS, 'westcoast_op01', 'All', 'accountNumber', 'asc');
  assert.equal(searchUsername.length, 1);
  assert.equal(searchUsername[0].id, 'demo-acc-1');

  const searchToken = filterAndSortAccounts(DEMO_ACCOUNTS, 'MP-UNL-EAST02-INF', 'All', 'accountNumber', 'asc');
  assert.equal(searchToken.length, 1);
  assert.equal(searchToken[0].id, 'demo-acc-2');
});

test('paginateItems clamps page boundaries and slices accurately', () => {
  const page1 = paginateItems(DEMO_ACCOUNTS, 1, 2);
  assert.equal(page1.items.length, 2);
  assert.equal(page1.totalPages, 2);
  assert.equal(page1.currentPage, 1);

  const pageOverflow = paginateItems(DEMO_ACCOUNTS, 99, 2);
  assert.equal(pageOverflow.currentPage, 2);
  assert.equal(pageOverflow.items.length, 2);
});

test('validateProvisionInput rejects invalid emails, IPs, and quantity bounds', () => {
  const badEmail = validateProvisionInput({
    platform: 'MegaPersonals + Gmail',
    quantity: 1,
    gmailAddress: 'not-an-email',
    gmailPassword: 'Password123!',
    megaEmail: 'valid@example.com',
    megaPassword: 'Password123!',
    associatedIp: '198.51.100.10',
  });
  assert.ok(badEmail);

  const badIp = validateProvisionInput({
    platform: 'MegaPersonals + Gmail',
    quantity: 1,
    gmailAddress: 'valid@gmail.com',
    gmailPassword: 'Password123!',
    megaEmail: 'valid@example.com',
    megaPassword: 'Password123!',
    associatedIp: '999.999.1.1',
  });
  assert.ok(badIp);

  const validInput: ProvisionFormInput = {
    platform: 'MegaPersonals + Gmail',
    quantity: 2,
    gmailAddress: 'valid@gmail.com',
    gmailPassword: 'Password123!',
    megaEmail: 'valid@example.com',
    megaPassword: 'Password123!',
    associatedIp: '198.51.100.10',
  };
  assert.equal(validateProvisionInput(validInput), null);
  assert.equal(isValidIpOrProxyAddress('http://proxy.example:8080'), true);
  assert.equal(isValidIpOrProxyAddress('socks5://proxy.example:1080'), true);
  assert.equal(isValidIpOrProxyAddress('http://user:pass@proxy.example:8080'), false);
  assert.equal(validateProvisionInput({ ...validInput, quantity: 100 }), null);
  assert.equal(
    validateProvisionInput({ ...validInput, quantity: 101 }),
    'Account quantity must be between 1 and 100.',
  );
});

test('validateAdvertisementInput and validateTokenInput enforce required fields', () => {
  assert.ok(
    validateAdvertisementInput({
      title: 'Hi',
      description: 'Short',
      category: 'General Services',
      usState: 'Florida',
      usCity: 'Miami',
    }),
  );
  assert.equal(
    validateAdvertisementInput({
      title: 'Valid Listing Title',
      description: 'Detailed description ready for manual review.',
      category: 'General Services',
      usState: 'Florida',
      usCity: 'Miami',
    }),
    null,
  );
  assert.ok(
    validateTokenInput({
      tokenReference: 'X',
      availableQuota: 0,
      expiresAt: '',
    }),
  );
});

test('computeReportsSummary aggregates accounts, ads, and unlimited token quota', () => {
  const report = computeReportsSummary(DEMO_ACCOUNTS, DEMO_ADS, DEMO_TOKENS);
  assert.equal(report.verificationRate, 50);
  assert.equal(report.totalAds, 2);
  assert.equal(report.readyDrafts, 1);
  assert.equal(report.hasUnlimited, true);
  assert.equal(report.totalQuota, 999999999);
  assert.equal(report.usedQuota, 180);
});

test('US_STATES_CATALOG covers all 50 states plus DC and AD_CATEGORIES includes Women Seeking Men', async () => {
  const { US_STATES_CATALOG, AD_CATEGORIES } = await import('./locations.ts');
  const { filterAdvertisements } = await import('./accountLogic.ts');
  assert.equal(US_STATES_CATALOG.length, 51);
  assert.ok(AD_CATEGORIES.includes('Women Seeking Men'));
  assert.ok(US_STATES_CATALOG.every((s) => s.cities.length >= 2 || s.stateCode === 'DC'));

  const byFlorida = filterAdvertisements(DEMO_ADS, { stateFilter: 'Florida' });
  assert.equal(byFlorida.length, 1);
  assert.equal(byFlorida[0].usCity, 'Miami');

  const bySearch = filterAdvertisements(DEMO_ADS, { searchQuery: 'los angeles' });
  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].usState, 'California');
});

test('getAccountTokenBalance preserves explicit balances and derives varied defaults', async () => {
  const { deriveDefaultTokenBalance, getAccountTokenBalance } = await import('./accountLogic.ts');
  const demoBalances = DEMO_ACCOUNTS.map((a) => getAccountTokenBalance(a));
  assert.equal(new Set(demoBalances).size, DEMO_ACCOUNTS.length);
  assert.equal(getAccountTokenBalance({ id: 'x', megaEmail: 'a@b.com', tokenBalance: 42 }), 42);
  assert.equal(
    getAccountTokenBalance({ id: 'acc_alpha', megaEmail: 'alpha@gmail.com' }),
    deriveDefaultTokenBalance('acc_alpha'),
  );
  const derivedSet = new Set(
    ['acc_1', 'acc_2', 'acc_3', 'acc_4', 'acc_5'].map((id) => deriveDefaultTokenBalance(id)),
  );
  assert.ok(derivedSet.size >= 3);
});

test('buildAutoQueuedAdDraft creates valid Women Seeking Men US-targeted drafts', async () => {
  const { buildAutoQueuedAdDraft, computeStateBreakdown } = await import('./accountLogic.ts');
  const ad1 = buildAutoQueuedAdDraft({
    accountId: 'acc_1',
    username: 'miami_host01',
    accountIndex: 0,
  });
  const ad2 = buildAutoQueuedAdDraft({
    accountId: 'acc_2',
    username: 'dallas_host02',
    accountIndex: 1,
  });
  const custom = buildAutoQueuedAdDraft({
    accountId: 'acc_3',
    username: 'vegas_host03',
    accountIndex: 2,
    usState: 'Nevada',
    usCity: 'Las Vegas',
  });

  assert.equal(ad1.category, 'Women Seeking Men');
  assert.equal(ad1.draftStatus, 'Ready');
  assert.equal(ad1.publishingStatus, 'Manual Workflow Pending');
  assert.equal(validateAdvertisementInput(ad1), null);
  assert.equal(validateAdvertisementInput(ad2), null);
  assert.equal(validateAdvertisementInput(custom), null);
  assert.notEqual(`${ad1.usCity},${ad1.usState}`, `${ad2.usCity},${ad2.usState}`);
  assert.equal(custom.usCity, 'Las Vegas');
  assert.equal(custom.usState, 'Nevada');

  const breakdown = computeStateBreakdown([
    ...DEMO_ADS,
    {
      ...ad1,
      id: 'tmp-1',
      ownerId: 'u',
      isDemo: true,
      publishingStatus: 'Published Manually',
      createdAtMs: 1,
      updatedAtMs: 1,
    },
  ]);
  const miami = breakdown.find((r) => r.location === 'Miami, Florida');
  assert.ok(miami);
  assert.equal(miami.count, 2);
  assert.equal(miami.published, 1);
});



