import type {
  AccountStats,
  AccountStatus,
  AdvertisementRecord,
  ApiTokenRecord,
  ManagedAccount,
  PlatformType,
} from '../types.ts';

export type SortField =
  | 'accountNumber'
  | 'gmailAddress'
  | 'megaEmail'
  | 'associatedIp'
  | 'accountStatus'
  | 'verificationStatus'
  | 'createdAtMs';

export type SortDirection = 'asc' | 'desc';

export function computeAccountStats(accounts: ManagedAccount[]): AccountStats {
  let successfulAccounts = 0;
  let pendingAccounts = 0;
  let verifiedAccounts = 0;

  for (const acc of accounts) {
    if (acc.accountStatus === 'Active') {
      successfulAccounts += 1;
    }
    if (
      acc.accountStatus === 'Pending' ||
      acc.verificationStatus === 'Pending Verification' ||
      acc.verificationStatus === 'Manual Check Required'
    ) {
      pendingAccounts += 1;
    }
    if (acc.verificationStatus === 'Verified') {
      verifiedAccounts += 1;
    }
  }

  return {
    totalAccounts: accounts.length,
    successfulAccounts,
    pendingAccounts,
    verifiedAccounts,
  };
}

export function filterAndSortAccounts(
  accounts: ManagedAccount[],
  searchQuery: string,
  statusFilter: AccountStatus | 'All',
  sortField: SortField,
  sortDirection: SortDirection,
): ManagedAccount[] {
  const q = searchQuery.trim().toLowerCase();

  const filtered = accounts.filter((acc) => {
    if (statusFilter !== 'All' && acc.accountStatus !== statusFilter) {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      String(acc.accountNumber).includes(q) ||
      (acc.username || '').toLowerCase().includes(q) ||
      acc.gmailAddress.toLowerCase().includes(q) ||
      acc.megaEmail.toLowerCase().includes(q) ||
      acc.associatedIp.toLowerCase().includes(q) ||
      (acc.generatedToken || '').toLowerCase().includes(q) ||
      acc.accountStatus.toLowerCase().includes(q) ||
      acc.verificationStatus.toLowerCase().includes(q) ||
      acc.notes.toLowerCase().includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (sortField) {
      case 'accountNumber':
        cmp = a.accountNumber - b.accountNumber;
        break;
      case 'createdAtMs':
        cmp = a.createdAtMs - b.createdAtMs;
        break;
      case 'gmailAddress':
        cmp = a.gmailAddress.localeCompare(b.gmailAddress);
        break;
      case 'megaEmail':
        cmp = a.megaEmail.localeCompare(b.megaEmail);
        break;
      case 'associatedIp':
        cmp = a.associatedIp.localeCompare(b.associatedIp);
        break;
      case 'accountStatus':
        cmp = a.accountStatus.localeCompare(b.accountStatus);
        break;
      case 'verificationStatus':
        cmp = a.verificationStatus.localeCompare(b.verificationStatus);
        break;
    }
    return sortDirection === 'asc' ? cmp : -cmp;
  });
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number,
): { items: T[]; currentPage: number; totalPages: number; totalItems: number } {
  const safePageSize = Math.max(1, pageSize);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * safePageSize;
  return {
    items: items.slice(start, start + safePageSize),
    currentPage,
    totalPages,
    totalItems,
  };
}

export function maskSecret(visible = false, revealedValue?: string): string {
  if (visible && revealedValue) {
    return revealedValue;
  }
  return '••••••••••••';
}

export function isValidEmailFormat(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length >= 3 && trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidIpAddress(ip: string): boolean {
  const trimmed = ip.trim();
  const ipv4 =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const ipv6 = /^[0-9a-fA-F:]{3,39}$/;
  return ipv4.test(trimmed) || (trimmed.includes(':') && ipv6.test(trimmed));
}

export function isValidIpOrProxyAddress(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length > 64) return false;
  if (isValidIpAddress(trimmed)) return true;

  try {
    const url = new URL(
      /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`,
    );
    return (
      ['http:', 'https:', 'socks4:', 'socks5:'].includes(url.protocol) &&
      Boolean(url.hostname) &&
      Boolean(url.port) &&
      !url.username &&
      !url.password &&
      (url.pathname === '' || url.pathname === '/') &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export interface ProvisionFormInput {
  platform: PlatformType;
  quantity: number;
  gmailAddress: string;
  gmailPassword: string;
  megaEmail: string;
  megaPassword: string;
  associatedIp: string;
}

export const MAX_PROVISION_QUANTITY = 100;

export function buildDemoEmailAddress(batchTag: string | number, sequence: number): string {
  return `demooperatormp${batchTag}${sequence}@example.com`;
}

export function validateProvisionInput(input: ProvisionFormInput): string | null {
  if (
    !Number.isInteger(input.quantity) ||
    input.quantity < 1 ||
    input.quantity > MAX_PROVISION_QUANTITY
  ) {
    return `Account quantity must be between 1 and ${MAX_PROVISION_QUANTITY}.`;
  }
  if (!isValidEmailFormat(input.gmailAddress)) {
    return 'Enter a valid existing authorized Gmail address.';
  }
  if (!input.gmailPassword || input.gmailPassword.length < 6) {
    return 'Gmail password / app credential must be at least 6 characters.';
  }
  if (!isValidEmailFormat(input.megaEmail)) {
    return 'Enter a valid MegaPersonals account email address.';
  }
  if (!input.megaPassword || input.megaPassword.length < 6) {
    return 'MegaPersonals password must be at least 6 characters.';
  }
  if (!isValidIpOrProxyAddress(input.associatedIp)) {
    return 'Enter an IPv4/IPv6 address or proxy address with a port. Do not include proxy credentials.';
  }
  return null;
}

export function validateAdvertisementInput(input: {
  title: string;
  description: string;
  category: string;
  usState: string;
  usCity: string;
}): string | null {
  if (input.title.trim().length < 3 || input.title.trim().length > 140) {
    return 'Advertisement title must be between 3 and 140 characters.';
  }
  if (input.description.trim().length < 10 || input.description.trim().length > 2000) {
    return 'Description must be between 10 and 2,000 characters.';
  }
  if (!input.category.trim()) {
    return 'Select a category.';
  }
  if (!input.usState.trim() || !input.usCity.trim()) {
    return 'Select both a US state and US city.';
  }
  return null;
}

export function validateTokenInput(input: {
  tokenReference: string;
  availableQuota: number;
  expiresAt: string;
}): string | null {
  if (input.tokenReference.trim().length < 2 || input.tokenReference.trim().length > 100) {
    return 'Token reference must be between 2 and 100 characters.';
  }
  if (!Number.isInteger(input.availableQuota) || input.availableQuota < 1) {
    return 'Available quota must be a positive integer.';
  }
  if (!input.expiresAt.trim()) {
    return 'Expiration date is required.';
  }
  return null;
}

export function computeReportsSummary(
  accounts: ManagedAccount[],
  ads: AdvertisementRecord[],
  tokens: ApiTokenRecord[],
) {
  const stats = computeAccountStats(accounts);
  const verificationRate =
    stats.totalAccounts > 0
      ? Math.round((stats.verifiedAccounts / stats.totalAccounts) * 100)
      : 0;
  const publishedAds = ads.filter((a) => a.publishingStatus === 'Published Manually').length;
  const readyDrafts = ads.filter((a) => a.draftStatus === 'Ready').length;
  const hasUnlimited = tokens.some((t) => t.isUnlimited || t.availableQuota >= 999999999);
  const totalQuota = hasUnlimited
    ? 999999999
    : tokens.reduce((sum, t) => sum + t.availableQuota, 0);
  const usedQuota = tokens.reduce((sum, t) => sum + t.usageCount, 0);

  return {
    ...stats,
    verificationRate,
    totalAds: ads.length,
    publishedAds,
    readyDrafts,
    totalQuota,
    usedQuota,
    hasUnlimited,
  };
}

export function filterAdvertisements(
  ads: AdvertisementRecord[],
  filters: {
    stateFilter?: string;
    cityFilter?: string;
    categoryFilter?: string;
    searchQuery?: string;
  },
): AdvertisementRecord[] {
  const q = (filters.searchQuery ?? '').trim().toLowerCase();
  const state = filters.stateFilter ?? 'All';
  const city = filters.cityFilter ?? 'All';
  const category = filters.categoryFilter ?? 'All';

  return ads.filter((ad) => {
    if (state !== 'All' && ad.usState !== state) return false;
    if (city !== 'All' && ad.usCity.toLowerCase() !== city.toLowerCase()) return false;
    if (category !== 'All' && ad.category !== category) return false;
    if (!q) return true;
    return (
      ad.title.toLowerCase().includes(q) ||
      ad.description.toLowerCase().includes(q) ||
      ad.usCity.toLowerCase().includes(q) ||
      ad.usState.toLowerCase().includes(q) ||
      ad.category.toLowerCase().includes(q)
    );
  });
}

export function deriveDefaultTokenBalance(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return 5 + (hash % 19) * 5;
}

export function getAccountTokenBalance(
  account: Pick<ManagedAccount, 'id' | 'megaEmail' | 'tokenBalance'>,
): number {
  if (
    typeof account.tokenBalance === 'number' &&
    Number.isFinite(account.tokenBalance) &&
    account.tokenBalance >= 0
  ) {
    return Math.min(1000000, Math.floor(account.tokenBalance));
  }
  return deriveDefaultTokenBalance(account.id || account.megaEmail || 'account');
}

export const DEFAULT_US_AD_TARGETS: Array<{ usState: string; usCity: string }> = [
  { usState: 'Florida', usCity: 'Miami' },
  { usState: 'Texas', usCity: 'Dallas' },
  { usState: 'California', usCity: 'Los Angeles' },
  { usState: 'Georgia', usCity: 'Atlanta' },
  { usState: 'Illinois', usCity: 'Chicago' },
  { usState: 'New York', usCity: 'New York City' },
  { usState: 'Arizona', usCity: 'Phoenix' },
  { usState: 'Nevada', usCity: 'Las Vegas' },
  { usState: 'Texas', usCity: 'Houston' },
  { usState: 'North Carolina', usCity: 'Charlotte' },
];

export function buildAutoQueuedAdDraft(input: {
  accountId: string;
  username: string;
  accountIndex: number;
  category?: string;
  usState?: string;
  usCity?: string;
}): {
  accountId: string;
  title: string;
  description: string;
  category: string;
  usState: string;
  usCity: string;
  draftStatus: 'Ready';
  publishingStatus: 'Manual Workflow Pending';
} {
  const target =
    input.usState?.trim() && input.usCity?.trim()
      ? { usState: input.usState.trim().slice(0, 60), usCity: input.usCity.trim().slice(0, 80) }
      : DEFAULT_US_AD_TARGETS[Math.abs(input.accountIndex) % DEFAULT_US_AD_TARGETS.length];
  const category = (input.category?.trim() || 'Women Seeking Men').slice(0, 80);
  const safeUser = (input.username.trim() || 'Verified Profile').slice(0, 40);
  const title = `${category} — ${target.usCity}, ${target.usState} (${safeUser})`.slice(0, 140);
  const description =
    `Auto-queued ${category} listing prepared for ${target.usCity}, ${target.usState}. Open Browser to review details, complete any portal check, and publish manually using your isolated session.`
      .slice(0, 2000);

  return {
    accountId: input.accountId,
    title,
    description,
    category,
    usState: target.usState,
    usCity: target.usCity,
    draftStatus: 'Ready',
    publishingStatus: 'Manual Workflow Pending',
  };
}

export function computeStateBreakdown(
  ads: AdvertisementRecord[],
): Array<{ location: string; count: number; published: number }> {
  const map = new Map<string, { count: number; published: number }>();
  for (const ad of ads) {
    const key = `${ad.usCity}, ${ad.usState}`;
    const current = map.get(key) ?? { count: 0, published: 0 };
    current.count += 1;
    if (ad.publishingStatus === 'Published Manually') {
      current.published += 1;
    }
    map.set(key, current);
  }
  return Array.from(map.entries())
    .map(([location, data]) => ({ location, ...data }))
    .sort((a, b) => b.count - a.count || a.location.localeCompare(b.location));
}



