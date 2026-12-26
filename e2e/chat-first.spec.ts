import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Chat-First coverage: deterministic slash execution, inline result cards,
 * role starters, workspace links and approval categories.
 *
 * The local Playwright stub server has no backend auth, so each test skips
 * gracefully when the app redirects to the login wall instead of failing.
 */

async function openAuthenticated(page: Page, path: string): Promise<boolean> {
  await page.goto(path);
  await page.waitForLoadState('domcontentloaded');
  if (/\/login(\?|$)/.test(page.url())) {
    return false;
  }
  const loginHeading = page.getByRole('heading', { name: 'Welcome back' });
  // Auth refresh settles asynchronously; wait briefly for the login wall to
  // render so the stub-server lane skips instead of racing the redirect.
  const loginVisible = await loginHeading
    .waitFor({ state: 'visible', timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (loginVisible || /\/login(\?|$)/.test(page.url())) {
    return false;
  }
  return true;
}

test.describe('Chat-First', () => {
  test('Tools Hub switches roles and links workspaces', async ({ page }) => {
    const ready = await openAuthenticated(page, '/tools');
    test.skip(!ready, 'Authentication unavailable for /tools');

    await expect(page.getByTestId('tools-hub-tool-study')).toBeVisible();
    await page.getByTestId('tools-hub-role-student').click();
    await expect(page.getByTestId('tools-hub-role-student')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('tools-hub-recommended-study')).toBeVisible();
    await page
      .getByTestId('tools-hub-recommended-study')
      .getByRole('button', { name: /Open/i })
      .click();
    await expect(page).toHaveURL(/\/study/);
  });

  test('role selection personalizes chat starters', async ({ page }) => {
    const ready = await openAuthenticated(page, '/c/new');
    test.skip(!ready, 'Authentication unavailable for chat');

    await page.evaluate(() => {
      localStorage.setItem('baanzon.chatFirst.role', JSON.stringify('student'));
      localStorage.setItem('baanzon.chatFirst.roleOnboardingDismissed', JSON.stringify(true));
    });
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    const starters = page.getByTestId('conversation-starters');
    if (!(await starters.isVisible().catch(() => false))) {
      test.skip(true, 'Chat starters are not rendered for this session');
    }
    await expect(starters).toHaveAttribute('data-role', 'student');
    await expect(page.getByText('Make a quiz and flashcards from my notes')).toBeVisible();
  });

  test('slash commands execute directly and render an inline result card', async ({ page }) => {
    const ready = await openAuthenticated(page, '/c/new');
    test.skip(!ready, 'Authentication unavailable for chat');

    await page.route('**/api/chat-first/execute', async (route) => {
      const body = route.request().postDataJSON() as { command?: string; prompt?: string };
      if (body.command === 'browse') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            toolId: 'browser-agent',
            toolName: 'browser_navigate',
            title: 'Browser plan',
            summary: 'Browser plan created and awaiting approval.',
            data: { runId: 'run-1', status: 'pending_approval' },
            url: '/browser-agent',
            approval: {
              category: 'browser',
              requiresApproval: true,
              allowedDecisions: ['approve', 'reject', 'edit'],
              labelKey: 'com_ui_approval_category_browser',
              fallbackLabel: 'Browser action',
              reason: 'Browser actions need approval.',
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          toolId: 'study',
          toolName: 'study_create_set',
          title: 'Photosynthesis basics',
          summary: 'Created a study set with 4 steps.',
          data: { setId: 'set-1', steps: 4 },
          url: '/study',
        }),
      });
    });

    const input = page.getByTestId('text-input');
    await input.fill('/study photosynthesis');
    await input.press('Enter');

    await expect(page.getByTestId('chat-first-slash-result')).toBeVisible();
    await expect(page.getByTestId('chat-first-tool-card-study')).toBeVisible();
    await expect(page.getByText('Photosynthesis basics')).toBeVisible();

    await page.getByTestId('chat-first-open-workspace-study').click();
    await expect(page).toHaveURL(/\/study\?setId=set-1/);

    await page.goto('/c/new');
    await page.waitForLoadState('domcontentloaded');
    const browseInput = page.getByTestId('text-input');
    if (!(await browseInput.isVisible().catch(() => false))) {
      test.skip(true, 'Composer unavailable for slash approval check');
    }
    await browseInput.fill('/browse https://example.com');
    await browseInput.press('Enter');
    await expect(page.getByTestId('chat-first-tool-card-browser-agent')).toBeVisible();
    await expect(page.getByText('Browser action')).toBeVisible();
  });
});
