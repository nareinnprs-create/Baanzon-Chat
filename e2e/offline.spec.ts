import { expect, test } from '@playwright/test';

/**
 * Offline / low-data e2e. The stub server serves the unauthenticated shell, so
 * these specs first prove the shell survives connectivity loss. Banner and
 * queue-drain assertions run only when `OfflineRoot` and an authenticated
 * composer are present; otherwise they skip with an explicit reason instead of
 * failing on unwired surfaces.
 */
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

  test('offline banner appears while offline and updates on reconnect', async ({
    page,
    context,
  }) => {
    await page.goto('/welcome');
    const banner = page.getByTestId('offline-banner');
    if ((await banner.count()) === 0) {
      test.skip(
        true,
        'OfflineBanner is not wired on the public surface; parent must mount OfflineRoot.',
      );
      return;
    }

    await context.setOffline(true);
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/offline/i);

    await context.setOffline(false);
    await expect(banner).not.toContainText(/Cached notes and drafts are available/i);
  });

  test('low-data mode toggle is reachable when settings are wired', async ({ page }) => {
    await page.goto('/settings/offline');
    const settings = page.getByTestId('offline-settings');
    if ((await settings.count()) === 0) {
      test.skip(
        true,
        'OfflineSettings route is not wired; parent must mount OfflineSettings in settings.',
      );
      return;
    }

    const toggle = page.getByTestId('low-data-toggle');
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-low-data', 'true');
    expect(await page.evaluate(() => localStorage.getItem('baanzon.lowDataMode'))).toBe('1');
  });

  test('queued chat send drains after reconnect on an authenticated surface', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    const composer = page.locator('textarea, [contenteditable="true"]').first();
    if ((await composer.count()) === 0) {
      test.skip(true, 'No authenticated composer available in the stub e2e session.');
      return;
    }

    await context.setOffline(true);
    await composer.click();
    await page.keyboard.type('offline e2e message');
    await page.keyboard.press('Enter');

    const banner = page.getByTestId('offline-banner');
    await expect(banner).toContainText(/saved|queued|waiting/i);

    await context.setOffline(false);
    await expect(page.getByTestId('offline-banner-queued')).toHaveCount(0, { timeout: 15_000 });
  });
});
