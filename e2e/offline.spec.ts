import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

/**
 * Offline / low-data e2e. The public shell test runs unauthenticated; the
 * banner, low-data, camera-scan and queue-drain tests mock a signed-in session
 * with Playwright route interception (same shape as chat-first-authenticated)
 * so `OfflineRoot` and the authenticated `/offline` route are actually mounted.
 */

const E2E_TOKEN = 'e2e-session-token';
const E2E_USER = {
  _id: 'e2e-user-1',
  id: 'e2e-user-1',
  name: 'E2E Tester',
  username: 'e2e-tester',
  email: 'e2e@example.com',
  role: 'USER',
  emailVerified: true,
  provider: 'local',
  avatar: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const STARTUP_CONFIG = {
  appTitle: 'Baanzon Chat',
  socialLogins: [],
  emailLoginEnabled: true,
  emailEnabled: false,
  registrationEnabled: false,
  socialLoginEnabled: false,
  passwordResetEnabled: false,
  discordLoginEnabled: false,
  facebookLoginEnabled: false,
  githubLoginEnabled: false,
  googleLoginEnabled: false,
  openidLoginEnabled: false,
  appleLoginEnabled: false,
  samlLoginEnabled: false,
  openidLabel: '',
  openidImageUrl: '',
  openidAutoRedirect: false,
  samlLabel: '',
  samlImageUrl: '',
  serverDomain: 'http://127.0.0.1:3080',
  showBirthdayIcon: false,
  helpAndFaqURL: '',
  sharedLinksEnabled: false,
  publicSharedLinksEnabled: false,
  allowAccountDeletion: false,
  interface: {
    agents: false,
    endpointsMenu: true,
    modelSelect: true,
    parameters: true,
    presets: true,
    prompts: true,
    bookmarks: true,
    multiConvo: false,
    temporaryChat: false,
  },
  modelSpecs: { list: [], prioritize: false },
  balance: { enabled: false },
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

async function mockAuthenticatedApi(page: Page) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method().toUpperCase();

    if (path === '/api/auth/refresh') {
      await json(route, { token: E2E_TOKEN, user: E2E_USER });
      return;
    }
    if (path === '/api/config') {
      await json(route, STARTUP_CONFIG);
      return;
    }
    if (path === '/api/user' && method === 'GET') {
      await json(route, E2E_USER);
      return;
    }
    if (path.startsWith('/api/roles/')) {
      await json(route, { name: path.split('/').pop(), permissions: {} });
      return;
    }
    if (path === '/api/endpoints') {
      await json(route, {
        openAI: { userProvide: false, order: 0, type: 'openAI' },
      });
      return;
    }
    if (path === '/api/models') {
      await json(route, { openAI: ['gpt-4o-mini'] });
      return;
    }
    if (path === '/api/convos' || path === '/api/convos/') {
      await json(route, { conversations: [], nextCursor: null });
      return;
    }
    if (path === '/api/projects') {
      await json(route, { projects: [], nextCursor: null });
      return;
    }
    if (path === '/api/agents' || path === '/api/agents/') {
      await json(route, { agents: [], nextCursor: null });
      return;
    }
    if (path === '/api/agents/chat/active') {
      await json(route, { activeJobIds: [] });
      return;
    }
    if (path === '/api/files') {
      await json(route, []);
      return;
    }
    if (path === '/api/tags') {
      await json(route, []);
      return;
    }
    if (path === '/api/notifications') {
      await json(route, { notifications: [], unreadCount: 0, nextCursor: null });
      return;
    }
    if (path === '/api/search/enable') {
      await json(route, false);
      return;
    }
    if (path === '/api/presets' || path === '/api/presets/') {
      await json(route, []);
      return;
    }
    await json(route, {});
  });
}

async function openAuthenticatedChat(page: Page) {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('baanzon.onboarding.v1', 'done');
    } catch {
      /* storage unavailable: the onboarding modal stays and the test fails visibly */
    }
  });
  await page.goto('/c/new');
  await expect(page.getByTestId('text-input')).toBeVisible({ timeout: 15_000 });
}

test.describe('offline & low-data', () => {
  test('shell stays usable across offline/online transitions', async ({ page, context }) => {
    await page.goto('/welcome');
    const heading = page.getByRole('heading', { level: 1 }).first();
    await expect(heading).toBeVisible();

    await context.setOffline(true);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(heading).toBeVisible();

    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
    await expect(heading).toBeVisible();
  });

  test('manifest exposes the share target and camera-scan shortcut', async ({ page }) => {
    const response = await page.request.get('/manifest.webmanifest');
    expect(response.ok()).toBe(true);
    const manifest = (await response.json()) as {
      share_target?: { action?: string };
      shortcuts?: Array<{ url?: string }>;
    };
    expect(manifest.share_target?.action).toBe('/share');
    expect(manifest.shortcuts?.map((shortcut) => shortcut.url)).toContain('/offline');
  });

  test('offline banner appears while offline and disappears on reconnect', async ({
    page,
    context,
  }) => {
    await mockAuthenticatedApi(page);
    await openAuthenticatedChat(page);

    const banner = page.getByTestId('offline-banner');
    await expect(banner).toHaveCount(0);

    await context.setOffline(true);
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/offline/i);
    await expect(banner).toContainText(/Cached notes and drafts are available/i);

    await context.setOffline(false);
    await expect(banner).toHaveCount(0);
  });

  test('/offline exposes low-data toggle and camera scan button', async ({ page }) => {
    await mockAuthenticatedApi(page);
    await page.goto('/offline');

    const settings = page.getByTestId('offline-settings');
    await expect(settings).toBeVisible();
    await expect(page.getByTestId('camera-scan-button')).toBeVisible();
    await expect(page.getByTestId('camera-scan-input')).toHaveAttribute('capture', 'environment');

    const toggle = page.getByTestId('low-data-toggle');
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-low-data', 'true');
    expect(await page.evaluate(() => localStorage.getItem('baanzon.lowDataMode'))).toBe('1');

    await toggle.click();
    await expect(page.locator('html')).not.toHaveAttribute('data-low-data', 'true');
    expect(await page.evaluate(() => localStorage.getItem('baanzon.lowDataMode'))).toBeNull();
  });

  test('queued chat send drains after reconnect on an authenticated surface', async ({
    page,
    context,
  }) => {
    await mockAuthenticatedApi(page);
    await openAuthenticatedChat(page);

    await context.setOffline(true);
    const banner = page.getByTestId('offline-banner');
    await expect(banner).toBeVisible();

    const composer = page.getByTestId('text-input');
    await composer.click();
    await composer.fill('offline e2e message');
    await composer.press('Enter');

    await expect(page.getByTestId('offline-banner-queued')).toContainText(/saved|queued|waiting/i);

    await context.setOffline(false);
    await expect(page.getByTestId('offline-banner-queued')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('offline-banner')).toHaveCount(0, { timeout: 15_000 });
  });
});
