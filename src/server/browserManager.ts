import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { BrowserLoginStatus, BrowserSessionStatus } from '../types.ts';

const OFFICIAL_PORTAL_URL = 'https://megapersonals.eu/users/auth/login';
const OFFICIAL_HOME_URL = 'https://megapersonals.eu/';
const OFFICIAL_POSTS_URL = 'https://megapersonals.eu/users/posts/list?publicDomain=megapersonals.eu';
const OFFICIAL_POST_ADD_URL = 'https://megapersonals.eu/users/posts/add?publicDomain=megapersonals.eu';
const PROFILE_STORAGE_DIR = '/tmp/mp-profiles';
const VIEWPORT_WIDTH = 1280;
const VIEWPORT_HEIGHT = 760;

function ensureProfileDir() {
  if (!fs.existsSync(PROFILE_STORAGE_DIR)) {
    fs.mkdirSync(PROFILE_STORAGE_DIR, { recursive: true });
  }
}

function getStorageStatePath(ownerId: string, accountId: string): string {
  ensureProfileDir();
  const safeKey = `${ownerId}_${accountId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return path.join(PROFILE_STORAGE_DIR, `${safeKey}.json`);
}

function resolveChromiumPath(): string | undefined {
  const candidates = [
    process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'],
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export type BrowserInteractionAction =
  | { type: 'click'; x: number; y: number }
  | { type: 'type'; text: string; submit?: boolean }
  | { type: 'key'; key: 'Enter' | 'Tab' | 'Backspace' | 'Escape' | 'ArrowDown' | 'ArrowUp' }
  | { type: 'scroll'; deltaY: number }
  | { type: 'navigate'; target: 'login' | 'home' | 'posts' | 'postAdd' | 'back' }
  | { type: 'fillCredentials'; email: string; password?: string }
  | { type: 'fillAd'; title: string; description: string; locationLabel?: string };

export interface LiveBrowserSession {
  sessionId: string;
  ownerId: string;
  accountId: string;
  megaEmail: string;
  isolationProfile: string;
  targetUrl: string;
  sessionStatus: BrowserSessionStatus;
  loginStatus: BrowserLoginStatus;
  pageTitle: string;
  statusMessage: string;
  screenshotBase64: string | null;
  startedAtMs: number;
  updatedAtMs: number;
  context: BrowserContext;
  page: Page;
}

class IsolatedBrowserManager {
  private browser: Browser | null = null;
  private sessions = new Map<string, LiveBrowserSession>();

  private async ensureBrowser(): Promise<Browser> {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }
    const executablePath = resolveChromiumPath();
    this.browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
      ],
    });
    return this.browser;
  }

  private async persistStorageIfAuthenticated(
    context: BrowserContext,
    ownerId: string,
    accountId: string,
    loginStatus: BrowserLoginStatus,
  ) {
    if (loginStatus !== 'Authenticated') return;
    try {
      const storagePath = getStorageStatePath(ownerId, accountId);
      await context.storageState({ path: storagePath });
    } catch {
      // Non-fatal if storage state cannot be saved
    }
  }

  private async fillLoginFieldsIfPresent(
    page: Page,
    email: string,
    password?: string,
  ): Promise<{ emailFilled: boolean; passwordFilled: boolean }> {
    let emailInput = page
      .locator(
        'input[type="email"], input[autocomplete="username"], input[name*="email" i], input[name*="user" i], input[name*="login" i], input[id*="email" i], input[id*="user" i], input[placeholder*="email" i], input[placeholder*="user" i]',
      )
      .first();
    let emailReady = await emailInput
      .waitFor({ state: 'visible', timeout: 5000 })
      .then(() => true, () => false);
    if (!emailReady) {
      emailInput = page
        .locator(
          'form input[type="text"]:not([name*="captcha" i]):not([id*="captcha" i]):not([placeholder*="code" i])',
        )
        .first();
      emailReady = await emailInput
        .waitFor({ state: 'visible', timeout: 1000 })
        .then(() => true, () => false);
    }
    if (!emailReady) {
      return { emailFilled: false, passwordFilled: false };
    }
    await emailInput.fill(email);

    if (!password) {
      return { emailFilled: true, passwordFilled: false };
    }

    const passwordInput = page.locator('input[type="password"]').first();
    const passwordReady = await passwordInput
      .waitFor({ state: 'visible', timeout: 3000 })
      .then(() => true, () => false);
    if (!passwordReady) {
      return { emailFilled: true, passwordFilled: false };
    }
    await passwordInput.fill(password);
    return { emailFilled: true, passwordFilled: true };
  }

  private async hasChallengeOrCaptcha(page: Page): Promise<boolean> {
    try {
      const title = ((await page.title()) || '').toLowerCase();
      const signals = await page.evaluate(() => ({
        text: document.body?.innerText?.slice(0, 2000) ?? '',
        hasCaptcha: Boolean(
          document.querySelector(
            'img[alt*="captcha" i], input[placeholder*="code from the picture" i], input[name*="captcha" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], .g-recaptcha, .h-captcha, .cf-turnstile',
          ),
        ),
      }));
      const bodyText = signals.text.toLowerCase();
      const isSecurityWall =
        title.includes('just a moment') ||
        title.includes('attention required') ||
        bodyText.includes('verify you are human') ||
        bodyText.includes('checking if the site connection is secure') ||
        bodyText.includes('you have been blocked') ||
        bodyText.includes('access denied');
      return isSecurityWall || signals.hasCaptcha;
    } catch {
      return true;
    }
  }

  private async submitLoginIfNoChallenge(page: Page): Promise<boolean> {
    try {
      if (await this.hasChallengeOrCaptcha(page)) {
        return false;
      }
      const passwordInput = page.locator('input[type="password"]').first();
      const hasPassword =
        (await passwordInput.count()) > 0 &&
        (await passwordInput.isVisible().catch(() => false));
      if (!hasPassword) {
        return false;
      }
      const pwValue = await passwordInput.inputValue().catch(() => '');
      if (!pwValue) {
        return false;
      }

      const submitBtn = page
        .locator(
          'button[type="submit"], input[type="submit"], button:has-text("Log in"), button:has-text("Sign in"), button:has-text("SUBMIT")',
        )
        .first();
      const canClick =
        (await submitBtn.count()) > 0 &&
        (await submitBtn.isVisible().catch(() => false)) &&
        (await submitBtn.isEnabled().catch(() => false));
      if (!canClick) {
        return false;
      }

      await submitBtn.click();
      await page.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(700);
      return true;
    } catch {
      return false;
    }
  }

  private async fillAdFieldsIfPresent(
    page: Page,
    title: string,
    description: string,
  ): Promise<boolean> {
    try {
      const titleInput = page
        .locator(
          'input[name*="title" i], input[name*="subject" i], input[placeholder*="title" i], input[placeholder*="headline" i]',
        )
        .first();
      const bodyInput = page
        .locator(
          'textarea[name*="body" i], textarea[name*="description" i], textarea[name*="text" i], textarea',
        )
        .first();
      let filled = false;
      if ((await titleInput.count()) > 0 && (await titleInput.isVisible().catch(() => false))) {
        await titleInput.fill(title.slice(0, 120));
        filled = true;
      }
      if ((await bodyInput.count()) > 0 && (await bodyInput.isVisible().catch(() => false))) {
        await bodyInput.fill(description.slice(0, 1800));
        filled = true;
      }
      return filled;
    } catch {
      return false;
    }
  }

  private async inspectPageState(
    page: Page,
    credentialsFilled = false,
    autoSubmitted = false,
    emailFilled = credentialsFilled,
  ): Promise<{
    sessionStatus: BrowserSessionStatus;
    loginStatus: BrowserLoginStatus;
    pageTitle: string;
    statusMessage: string;
    screenshotBase64: string | null;
  }> {
    let pageTitle = 'MegaPersonals Portal';
    let currentUrl = page.url() || OFFICIAL_PORTAL_URL;
    let bodyText = '';
    let hasPasswordInput = false;
    let hasImageCaptcha = false;

    try {
      pageTitle = (await page.title()) || 'MegaPersonals Portal';
      const pageSignals = await page.evaluate(() => ({
        text: document.body?.innerText?.slice(0, 2000) ?? '',
        hasPassword: Boolean(document.querySelector('input[type="password"]')),
        hasImageCaptcha: Boolean(
          document.querySelector(
            'img[alt*="captcha" i], input[placeholder*="code from the picture" i], input[name*="captcha" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], .g-recaptcha, .h-captcha, .cf-turnstile',
          ),
        ),
      }));
      bodyText = pageSignals.text.toLowerCase();
      hasPasswordInput = pageSignals.hasPassword;
      hasImageCaptcha = pageSignals.hasImageCaptcha;
    } catch {
      // Ignore evaluation issues on interstitial transitions
    }

    let screenshotBase64: string | null = null;
    try {
      const buf = await page.screenshot({ type: 'png' });
      screenshotBase64 = buf.toString('base64');
    } catch {
      screenshotBase64 = null;
    }

    const lowerTitle = pageTitle.toLowerCase();
    const isBlockingSecurityWall =
      lowerTitle.includes('just a moment') ||
      lowerTitle.includes('attention required') ||
      bodyText.includes('verify you are human') ||
      bodyText.includes('checking if the site connection is secure') ||
      bodyText.includes('you have been blocked') ||
      bodyText.includes('access denied') ||
      (bodyText.includes('phone verification') && !currentUrl.includes('/users/auth/login'));

    if (isBlockingSecurityWall) {
      return {
        sessionStatus: 'Paused - Manual Verification',
        loginStatus: 'Challenge Detected',
        pageTitle,
        statusMessage: 'Portal presented a security challenge. Complete the check directly in the interactive viewport below.',
        screenshotBase64,
      };
    }

    if (currentUrl.includes('/users/auth/login') || hasPasswordInput) {
      const msg = hasImageCaptcha
        ? credentialsFilled
          ? 'MegaPersonals login page is open with your account credentials filled. Click the CAPTCHA field in the viewport, enter the code below, and submit.'
          : emailFilled
            ? 'Your saved email is filled. Enter the password and complete the CAPTCHA directly in the interactive viewport.'
            : 'MegaPersonals login page is open in an isolated browser session. Enter your email, password, and image code directly in the interactive viewport.'
        : autoSubmitted
          ? 'Credentials were submitted automatically, and MegaPersonals stayed on the login page. Check the credentials or complete any prompt shown in the viewport.'
          : credentialsFilled
            ? 'MegaPersonals login form is open with your account credentials filled.'
            : emailFilled
              ? 'Your saved email is filled. Enter the password directly in the interactive viewport to continue.'
            : 'MegaPersonals login form is open in an isolated browser session.';
      return {
        sessionStatus: 'Active',
        loginStatus: 'Portal Loaded',
        pageTitle,
        statusMessage: msg,
        screenshotBase64,
      };
    }

    if (currentUrl.includes('/users/') && !currentUrl.includes('/register')) {
      return {
        sessionStatus: 'Active',
        loginStatus: 'Authenticated',
        pageTitle,
        statusMessage: 'Isolated browser session is active inside the MegaPersonals account portal.',
        screenshotBase64,
      };
    }

    return {
      sessionStatus: 'Active',
      loginStatus: 'Portal Loaded',
      pageTitle,
      statusMessage: 'Isolated browser session connected to official MegaPersonals portal.',
      screenshotBase64,
    };
  }

  private async finishSessionLaunch(
    record: LiveBrowserSession,
    params: {
      megaEmail: string;
      megaPassword?: string;
    },
    timeoutMs: number,
    hasSavedStorage: boolean,
  ): Promise<void> {
    const { context, page } = record;
    try {
      await page.goto(hasSavedStorage ? OFFICIAL_HOME_URL : OFFICIAL_PORTAL_URL, {
        waitUntil: 'commit',
        timeout: timeoutMs,
      });
      let filled = await this.fillLoginFieldsIfPresent(
        page,
        params.megaEmail,
        params.megaPassword,
      );
      if (!filled.emailFilled && hasSavedStorage && params.megaPassword) {
        await page.goto(OFFICIAL_PORTAL_URL, {
          waitUntil: 'commit',
          timeout: timeoutMs,
        });
        filled = await this.fillLoginFieldsIfPresent(
          page,
          params.megaEmail,
          params.megaPassword,
        );
      }
      const autoSubmitted =
        filled.emailFilled && filled.passwordFilled
          ? await this.submitLoginIfNoChallenge(page)
          : false;
      let inspected = await this.inspectPageState(
        page,
        filled.emailFilled && filled.passwordFilled,
        autoSubmitted,
        filled.emailFilled,
      );
      if (inspected.loginStatus === 'Authenticated') {
        await this.persistStorageIfAuthenticated(
          context,
          record.ownerId,
          record.accountId,
          inspected.loginStatus,
        );
        if (new URL(page.url()).pathname !== '/') {
          await page.goto(OFFICIAL_HOME_URL, {
            waitUntil: 'commit',
            timeout: timeoutMs,
          });
          inspected = await this.inspectPageState(
            page,
            filled.emailFilled && filled.passwordFilled,
            autoSubmitted,
            filled.emailFilled,
          );
        }
        if (inspected.sessionStatus === 'Active') {
          inspected = {
            ...inspected,
            loginStatus: 'Authenticated',
            statusMessage: 'Signed in to MegaPersonals; the homepage is open in the isolated browser.',
          };
        }
      }
      if (this.sessions.get(record.sessionId) !== record) return;
      record.targetUrl = page.url() || OFFICIAL_HOME_URL;
      record.sessionStatus = inspected.sessionStatus;
      record.loginStatus = inspected.loginStatus;
      record.pageTitle = inspected.pageTitle;
      record.statusMessage = inspected.statusMessage;
      record.screenshotBase64 = inspected.screenshotBase64;
      record.updatedAtMs = Date.now();
      await this.persistStorageIfAuthenticated(
        context,
        record.ownerId,
        record.accountId,
        record.loginStatus,
      );
    } catch (error) {
      if (this.sessions.get(record.sessionId) !== record) return;
      const msg =
        error instanceof Error ? error.message : 'Unable to reach official MegaPersonals portal.';
      record.sessionStatus = 'Error';
      record.loginStatus = 'Not Started';
      record.pageTitle = 'Connection Notice';
      record.statusMessage = `Isolated browser opened, but navigation failed: ${msg.slice(0, 180)}`;
      try {
        const buf = await page.screenshot({ type: 'png' });
        record.screenshotBase64 = buf.toString('base64');
      } catch {
        record.screenshotBase64 = null;
      }
      record.updatedAtMs = Date.now();
    }
  }

  async openSession(params: {
    ownerId: string;
    accountId: string;
    megaEmail: string;
    megaPassword?: string;
    timeoutSec?: number;
  }): Promise<Omit<LiveBrowserSession, 'context' | 'page'>> {
    for (const [id, existing] of this.sessions.entries()) {
      if (existing.ownerId === params.ownerId && existing.accountId === params.accountId) {
        await this.closeSession(id, params.ownerId);
      }
    }

    const sessionId = `sess_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const isolationProfile = `iso-${params.accountId.slice(0, 12)}-${sessionId.slice(-6)}`;
    const now = Date.now();
    const timeoutMs = Math.min(Math.max((params.timeoutSec ?? 25) * 1000, 5000), 60000);
    const storagePath = getStorageStatePath(params.ownerId, params.accountId);
    const hasSavedStorage = fs.existsSync(storagePath);

    const browser = await this.ensureBrowser();
    const context = await browser.newContext({
      viewport: { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT },
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ...(hasSavedStorage ? { storageState: storagePath } : {}),
    });
    const page = await context.newPage();
    const record: LiveBrowserSession = {
      sessionId,
      ownerId: params.ownerId,
      accountId: params.accountId,
      megaEmail: params.megaEmail,
      isolationProfile,
      targetUrl: OFFICIAL_HOME_URL,
      sessionStatus: 'Launching',
      loginStatus: 'Not Started',
      pageTitle: 'Connecting to MegaPersonals',
      statusMessage: 'Starting isolated browser and connecting to MegaPersonals.',
      screenshotBase64: null,
      startedAtMs: now,
      updatedAtMs: now,
      context,
      page,
    };

    this.sessions.set(sessionId, record);
    void this.finishSessionLaunch(record, params, timeoutMs, hasSavedStorage);
    return this.serialize(record);
  }

  async interactSession(
    sessionId: string,
    ownerId: string,
    action: BrowserInteractionAction,
  ): Promise<Omit<LiveBrowserSession, 'context' | 'page'> | null> {
    const record = this.sessions.get(sessionId);
    if (!record || record.ownerId !== ownerId) {
      return null;
    }
    if (record.sessionStatus === 'Closed') {
      return this.serialize(record);
    }
    if (record.sessionStatus === 'Launching') {
      return this.serialize(record);
    }

    const page = record.page;
    let emailFilled = false;
    let credentialsFilled = false;
    let autoSubmitted = false;
    let adFilled = false;

    try {
      if (action.type === 'click') {
        const x = Math.min(Math.max(Math.round(action.x), 0), VIEWPORT_WIDTH);
        const y = Math.min(Math.max(Math.round(action.y), 0), VIEWPORT_HEIGHT);
        await page.mouse.click(x, y);
        await page.waitForTimeout(450);
      } else if (action.type === 'type') {
        await page.keyboard.type(action.text, { delay: 20 });
        if (action.submit) {
          await page.keyboard.press('Enter');
        }
        await page.waitForTimeout(450);
      } else if (action.type === 'key') {
        await page.keyboard.press(action.key);
        await page.waitForTimeout(350);
      } else if (action.type === 'scroll') {
        const deltaY = Math.min(Math.max(Math.round(action.deltaY), -1200), 1200);
        await page.mouse.wheel(0, deltaY);
        await page.waitForTimeout(250);
      } else if (action.type === 'navigate') {
        if (action.target === 'login') {
          await page.goto(OFFICIAL_PORTAL_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
        } else if (action.target === 'home') {
          await page.goto(OFFICIAL_HOME_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
        } else if (action.target === 'posts') {
          await page.goto(OFFICIAL_POSTS_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
        } else if (action.target === 'postAdd') {
          await page.goto(OFFICIAL_POST_ADD_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
        } else {
          await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => undefined);
        }
        await page.waitForTimeout(350);
      } else if (action.type === 'fillCredentials') {
        const filled = await this.fillLoginFieldsIfPresent(
          page,
          action.email,
          action.password,
        );
        emailFilled = filled.emailFilled;
        credentialsFilled = filled.emailFilled && filled.passwordFilled;
        if (credentialsFilled) {
          autoSubmitted = await this.submitLoginIfNoChallenge(page);
        }
        await page.waitForTimeout(200);
      } else if (action.type === 'fillAd') {
        if (!page.url().includes('/users/posts/add')) {
          await page
            .goto(OFFICIAL_POST_ADD_URL, { waitUntil: 'domcontentloaded', timeout: 20000 })
            .catch(() => undefined);
          await page.waitForTimeout(450);
        }
        adFilled = await this.fillAdFieldsIfPresent(page, action.title, action.description);
        await page.waitForTimeout(250);
      }
    } catch {
      // Fall through and inspect whatever state the page is in
    }

    const inspected = await this.inspectPageState(
      page,
      credentialsFilled,
      autoSubmitted,
      emailFilled,
    );
    record.sessionStatus = inspected.sessionStatus;
    record.loginStatus = inspected.loginStatus;
    record.pageTitle = inspected.pageTitle;
    record.statusMessage = adFilled
      ? 'Advertisement draft fields populated in MegaPersonals post editor. Review details and complete any confirmation check in the viewport.'
      : inspected.statusMessage;
    record.screenshotBase64 = inspected.screenshotBase64;
    record.targetUrl = page.url() || record.targetUrl;
    record.updatedAtMs = Date.now();
    await this.persistStorageIfAuthenticated(
      record.context,
      record.ownerId,
      record.accountId,
      record.loginStatus,
    );
    return this.serialize(record);
  }

  async refreshSession(
    sessionId: string,
    ownerId: string,
  ): Promise<Omit<LiveBrowserSession, 'context' | 'page'> | null> {
    const record = this.sessions.get(sessionId);
    if (!record || record.ownerId !== ownerId) {
      return null;
    }
    if (record.sessionStatus === 'Closed') {
      return this.serialize(record);
    }
    if (record.sessionStatus === 'Launching') {
      return this.serialize(record);
    }
    const inspected = await this.inspectPageState(record.page);
    record.sessionStatus = inspected.sessionStatus;
    record.loginStatus = inspected.loginStatus;
    record.pageTitle = inspected.pageTitle;
    record.statusMessage = inspected.statusMessage;
    record.screenshotBase64 = inspected.screenshotBase64;
    record.targetUrl = record.page.url() || record.targetUrl;
    record.updatedAtMs = Date.now();
    await this.persistStorageIfAuthenticated(
      record.context,
      record.ownerId,
      record.accountId,
      record.loginStatus,
    );
    return this.serialize(record);
  }

  async closeSession(
    sessionId: string,
    ownerId: string,
  ): Promise<Omit<LiveBrowserSession, 'context' | 'page'> | null> {
    const record = this.sessions.get(sessionId);
    if (!record || record.ownerId !== ownerId) {
      return null;
    }
    await this.persistStorageIfAuthenticated(
      record.context,
      record.ownerId,
      record.accountId,
      record.loginStatus,
    );
    try {
      await record.context.close();
    } catch {
      // Context already closed
    }
    record.sessionStatus = 'Closed';
    record.statusMessage = 'Isolated browser context closed cleanly.';
    record.updatedAtMs = Date.now();
    const serialized = this.serialize(record);
    this.sessions.delete(sessionId);
    return serialized;
  }

  async shutdownAll(): Promise<void> {
    for (const record of this.sessions.values()) {
      try {
        await record.context.close();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.sessions.clear();
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // Ignore cleanup errors
      }
      this.browser = null;
    }
  }

  private serialize(
    record: LiveBrowserSession,
  ): Omit<LiveBrowserSession, 'context' | 'page'> {
    return {
      sessionId: record.sessionId,
      ownerId: record.ownerId,
      accountId: record.accountId,
      megaEmail: record.megaEmail,
      isolationProfile: record.isolationProfile,
      targetUrl: record.targetUrl,
      sessionStatus: record.sessionStatus,
      loginStatus: record.loginStatus,
      pageTitle: record.pageTitle,
      statusMessage: record.statusMessage,
      screenshotBase64: record.screenshotBase64,
      startedAtMs: record.startedAtMs,
      updatedAtMs: record.updatedAtMs,
    };
  }
}

export const browserManager = new IsolatedBrowserManager();
