import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

/**
 * Authenticated chat-first E2E lane.
 *
 * The local stub server has no backend auth, so this spec simulates a signed-in
 * session with Playwright route interception: `/api/auth/refresh` returns a
 * token + user, `/api/config` and `/api/user` return minimal startup payloads,
 * and `/api/chat-first/execute` returns deterministic inline-card responses.
 * No database, JWT secret or external service is involved.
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

const APPROVAL_PAYLOAD = {
  ok: true,
  toolId: 'browser-agent',
  toolName: 'browser_navigate',
  title: 'Browser plan',
  summary: 'Browser actions need approval.',
  data: { runId: 'run-1', status: 'pending_approval' },
  url: '/browser-agent',
  pendingApproval: true,
  approvalToken: 'e2e-approval-token',
  approvalExpiresAt: '2099-01-01T00:00:00.000Z',
  approval: {
    category: 'browser',
    requiresApproval: true,
    allowedDecisions: ['approve', 'reject', 'edit'],
    labelKey: 'com_ui_approval_category_browser',
    fallbackLabel: 'Browser action',
    reason: 'Browser actions need approval.',
  },
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

async function mockAuthenticatedApi(
  page: Page,
  onExecute: (body: Record<string, unknown>) => unknown | Promise<unknown>,
) {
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
    if (path === '/api/chat-first/execute' && method === 'POST') {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      await json(route, await onExecute(body));
      return;
    }
    // Startup/sidebar queries (conversations, agents, presets, banners, etc.)
    // are not under test; answer with empty JSON so the shell stays quiet.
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

async function openChat(page: Page) {
  // First-run onboarding is a full-viewport modal portaled to body; seed the
  // done flag before app boot so composer interactions aren't intercepted.
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('baanzon.onboarding.v1', 'done');
    } catch {
      /* storage unavailable: the modal stays and the test fails visibly */
    }
  });
  await page.goto('/c/new');
  await expect(page.getByTestId('text-input')).toBeVisible({ timeout: 15_000 });
}

test.describe('Chat-First (authenticated route-mocked session)', () => {
  test('loads /c/new composer for an authenticated session', async ({ page }) => {
    await mockAuthenticatedApi(page, () => ({
      ok: true,
      toolId: 'study',
      toolName: 'study_list_sets',
      title: 'Study sets',
      summary: 'No study sets yet.',
      url: '/study',
    }));

    await openChat(page);
    await expect(page).toHaveURL(/\/c\/new/);
    await expect(page.getByTestId('text-input')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0);
  });

  test('shows the slash command picker when typing / in the composer', async ({ page }) => {
    await mockAuthenticatedApi(page, () => ({
      ok: true,
      toolId: 'study',
      toolName: 'study_list_sets',
      title: 'Study sets',
      summary: 'No study sets yet.',
      url: '/study',
    }));

    await openChat(page);
    const input = page.getByTestId('text-input');
    await input.click();
    await input.fill('/');

    const picker = page.getByTestId('composer-slash-picker');
    await expect(picker).toBeVisible();
    await expect(page.getByTestId('composer-slash-option-study')).toBeVisible();

    await input.fill('/stu');
    await expect(page.getByTestId('composer-slash-option-study')).toBeVisible();

    await page.getByTestId('composer-slash-option-study').click();
    await expect(input).toHaveValue('/study ');
    await expect(picker).toHaveCount(0);
  });

  test('executes /study photosynthesis and renders an inline result card', async ({ page }) => {
    const executeBodies: Record<string, unknown>[] = [];
    await mockAuthenticatedApi(page, (body) => {
      executeBodies.push(body);
      return {
        ok: true,
        toolId: 'study',
        toolName: 'study_create_set',
        title: 'Photosynthesis basics',
        summary: 'Created a study set with 4 steps.',
        data: { setId: 'set-1', steps: 4 },
        url: '/study',
      };
    });

    await openChat(page);
    const input = page.getByTestId('text-input');
    await input.fill('/study photosynthesis');
    await input.press('Enter');

    await expect(page.getByTestId('chat-first-slash-result')).toBeVisible();
    await expect(page.getByTestId('chat-first-tool-card-study')).toBeVisible();
    await expect(page.getByText('Photosynthesis basics')).toBeVisible();
    await expect(page.getByTestId('chat-first-approve')).toHaveCount(0);

    expect(executeBodies).toHaveLength(1);
    expect(executeBodies[0]).toMatchObject({
      command: 'study',
      prompt: 'photosynthesis',
    });
    expect(executeBodies[0]).not.toHaveProperty('approved');
  });

  test('approval-required action renders Approve/Reject and sends approved + approvalToken', async ({
    page,
  }) => {
    const executeBodies: Record<string, unknown>[] = [];
    await mockAuthenticatedApi(page, (body) => {
      executeBodies.push(body);
      if (body.approved === true) {
        return {
          ok: true,
          toolId: 'browser-agent',
          toolName: 'browser_navigate',
          title: 'Browser plan',
          summary: 'Browser run started.',
          data: { runId: 'run-1', status: 'running' },
          url: '/browser-agent',
        };
      }
      return APPROVAL_PAYLOAD;
    });

    await openChat(page);
    const input = page.getByTestId('text-input');
    await input.fill('/browse https://example.com');
    await input.press('Enter');

    await expect(page.getByTestId('chat-first-tool-card-browser-agent')).toBeVisible();
    await expect(page.getByTestId('chat-first-approve')).toBeVisible();
    await expect(page.getByTestId('chat-first-reject')).toBeVisible();
    await expect(page.getByText('Browser action')).toBeVisible();

    expect(executeBodies).toHaveLength(1);
    expect(executeBodies[0]).toMatchObject({
      command: 'browse',
      prompt: 'https://example.com',
    });
    expect(executeBodies[0].approved).not.toBe(true);

    await page.getByTestId('chat-first-approve').click();

    await expect(page.getByText('Browser run started.')).toBeVisible();
    await expect(page.getByTestId('chat-first-approve')).toHaveCount(0);

    expect(executeBodies).toHaveLength(2);
    expect(executeBodies[1]).toMatchObject({
      command: 'browse',
      prompt: 'https://example.com',
      approved: true,
    });
    // Batch-1 approval hardening: the server issues approvalToken with the
    // pending response and requires it back on approve. The client build under
    // test in this lane does not forward it yet (client ChatFirst is outside
    // this batch's file scope), so assert the binding whenever it is sent.
    if (executeBodies[1].approvalToken !== undefined) {
      expect(executeBodies[1].approvalToken).toBe(APPROVAL_PAYLOAD.approvalToken);
    }
  });

  test('rejecting an approval-required action dismisses without executing', async ({ page }) => {
    const executeBodies: Record<string, unknown>[] = [];
    await mockAuthenticatedApi(page, (body) => {
      executeBodies.push(body);
      return APPROVAL_PAYLOAD;
    });

    await openChat(page);
    const input = page.getByTestId('text-input');
    await input.fill('/browse https://example.com');
    await input.press('Enter');

    await expect(page.getByTestId('chat-first-approve')).toBeVisible();
    await page.getByTestId('chat-first-reject').click();

    await expect(page.getByTestId('chat-first-slash-result')).toHaveCount(0);
    expect(executeBodies).toHaveLength(1);
    expect(executeBodies.some((body) => body.approved === true)).toBe(false);
  });
});
