export type NavSection =
  | 'dashboard'
  | 'accounts'
  | 'account-creation'
  | 'advertisements'
  | 'history'
  | 'tokens'
  | 'settings'
  | 'reports'
  | 'help';

export type PlatformType =
  | 'MegaPersonals + Gmail'
  | 'MegaPersonals Only'
  | 'Gmail Authorized Sync';

export interface AdminSession {
  token: string;
  username: string;
  role: 'super_admin' | 'client_viewer';
  expiresAt: number;
}

export interface DefaultAccountProfile {
  username: string;
  email: string;
  password: string;
}

export type AccountStatus = 'Active' | 'Pending' | 'Paused' | 'Failed' | 'Disabled';

export type VerificationStatus =
  | 'Verified'
  | 'Pending Verification'
  | 'Manual Check Required'
  | 'Unverified';

export interface ManagedAccount {
  id: string;
  ownerId: string;
  accountNumber: number;
  platform: PlatformType;
  username: string;
  gmailAddress: string;
  gmailPasswordEncrypted: string;
  megaEmail: string;
  megaPasswordEncrypted: string;
  associatedIp: string;
  generatedToken: string;
  tokenBalance?: number;
  accountStatus: AccountStatus;
  verificationStatus: VerificationStatus;
  isDemo: boolean;
  notes: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AccountConnection {
  id: string;
  ownerId: string;
  accountId: string;
  serviceName: 'Gmail OAuth' | 'MegaPersonals Portal' | 'Authorized Webhook';
  connectionStatus: 'Connected' | 'Awaiting Verification' | 'Disconnected' | 'Error';
  lastCheckedAtMs: number;
  createdAtMs: number;
}

export type BrowserSessionStatus =
  | 'Launching'
  | 'Active'
  | 'Paused - Manual Verification'
  | 'Closed'
  | 'Error';

export type BrowserLoginStatus =
  | 'Not Started'
  | 'Portal Loaded'
  | 'Manual Login Required'
  | 'Authenticated'
  | 'Challenge Detected';

export interface BrowserSessionRecord {
  id: string;
  ownerId: string;
  accountId: string;
  megaEmail: string;
  sessionStatus: BrowserSessionStatus;
  loginStatus: BrowserLoginStatus;
  targetUrl: string;
  isolationProfile: string;
  startedAtMs: number;
  updatedAtMs: number;
  screenshotBase64?: string;
  pageTitle?: string;
  statusMessage?: string;
}

export interface AdvertisementRecord {
  id: string;
  ownerId: string;
  accountId: string;
  title: string;
  description: string;
  category: string;
  usState: string;
  usCity: string;
  draftStatus: 'Draft' | 'Ready';
  publishingStatus: 'Not Published' | 'Manual Workflow Pending' | 'Published Manually' | 'Archived';
  isDemo: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LocationEntry {
  id: string;
  ownerId: string;
  stateCode: string;
  stateName: string;
  cityName: string;
  createdAtMs: number;
}

export type TokenType =
  | 'Authorized Gmail OAuth'
  | 'MegaPersonals Partner API'
  | 'Playwright Session Runner'
  | 'Webhook Signing';

export type TokenStatus = 'Active' | 'Expiring Soon' | 'Revoked' | 'Quota Exhausted';

export interface ApiTokenRecord {
  id: string;
  ownerId: string;
  tokenReference: string;
  tokenType: TokenType;
  usageCount: number;
  availableQuota: number;
  isUnlimited?: boolean;
  expiresAt: string;
  status: TokenStatus;
  isDemo: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ActivityLogRecord {
  id: string;
  ownerId: string;
  action: string;
  category: 'Provisioning' | 'Browser Session' | 'Credentials' | 'Advertisement' | 'Token' | 'Settings';
  targetLabel: string;
  status: 'Success' | 'Warning' | 'Paused' | 'Error' | 'Info';
  details: string;
  createdAtMs: number;
}

export interface PostingHistoryRecord {
  id: string;
  ownerId: string;
  advertisementId: string;
  adTitle: string;
  accountEmail: string;
  locationLabel: string;
  method: 'Manual Publish Workflow' | 'Authorized Integration';
  outcome: 'Completed' | 'Awaiting Manual Verification' | 'Cancelled';
  notes: string;
  createdAtMs: number;
}

export interface ApplicationSettingsRecord {
  ownerId: string;
  defaultPlatform: PlatformType;
  browserTimeoutSec: number;
  pauseOnVerification: boolean;
  strictSessionIsolation: boolean;
  maskPasswordsByDefault: boolean;
  rowsPerPage: number;
  updatedAtMs: number;
}

export interface AccountStats {
  totalAccounts: number;
  successfulAccounts: number;
  pendingAccounts: number;
  verifiedAccounts: number;
}
