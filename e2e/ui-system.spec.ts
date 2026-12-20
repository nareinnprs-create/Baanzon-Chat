import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * UI system smoke + visual capture for the public landing (`/`) and the UI Kit
 * catalogue (`/ui-kit`). Runs against the local stub server with no credentials.
 *
 * `/ui-kit` must be wired as a public route (outside AuthLayout) to
 * `~/components/UiKit` (default export `UiKitView`). Until that route exists
 * the catalogue test skips with the reason below instead of failing.
 *
 * Screenshots are attached to the Playwright report rather than diffed against a
 * checked-in baseline, so a font or platform difference cannot fail CI; the
 * assertions cover layout overflow, computed token surfaces and axe
 * critical/serious violations.
 */

async function blockingViolations(page: import('@playwright/test').Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return results.violations
    .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.length,
    }));
}

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

test.describe('UI system — public landing', () => {
  test('renders on semantic tokens without overflow or blocking a11y issues', async ({
    page,
  }, testInfo) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/welcome(\?|$)/);
    await expect(page.getByRole('heading', { level: 1, name: /Ask anything/ })).toBeVisible();

    // The page paints a themed surface (not transparent) with the brand sans stack.
    const surface = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const root = getComputedStyle(document.documentElement);
      return {
        bodyBackground: body.backgroundColor,
        bodyColor: body.color,
        primary: root.getPropertyValue('--surface-primary').trim(),
        textPrimary: root.getPropertyValue('--text-primary').trim(),
        radius: root.getPropertyValue('--radius').trim(),
        motionFast: root.getPropertyValue('--dur-fast').trim(),
      };
    });
    expect(surface.bodyBackground).not.toBe('rgba(0, 0, 0, 0)');
    expect(surface.primary).not.toBe('');
    expect(surface.textPrimary).not.toBe('');
    expect(surface.radius).not.toBe('');
    expect(surface.motionFast).not.toBe('');

    await expectNoHorizontalOverflow(page);
    expect(await blockingViolations(page)).toEqual([]);

    await testInfo.attach('landing-light.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });

  test('landing holds its layout on a 390px mobile viewport', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page).toHaveURL(/\/welcome(\?|$)/);
    await expect(page.getByRole('heading', { level: 1, name: /Ask anything/ })).toBeVisible();

    await expectNoHorizontalOverflow(page);
    expect(await blockingViolations(page)).toEqual([]);

    await testInfo.attach('landing-mobile.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });
});

test.describe('UI system — UI Kit catalogue', () => {
  test('renders specimens, opens overlays and passes axe in light and dark modes', async ({
    page,
  }, testInfo) => {
    await page.goto('/ui-kit');
    const kit = page.getByTestId('ui-kit-view');
    await expect(kit).toBeVisible();

    await expect(page.getByRole('heading', { level: 1, name: 'UI Kit' })).toBeVisible();
    await expect(kit.getByRole('heading', { level: 2, name: 'Buttons' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(await blockingViolations(page)).toEqual([]);

    await testInfo.attach('ui-kit-light.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });

    // Overlay previews open and close with the keyboard.
    await page.getByRole('button', { name: 'Open dialog preview' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // Dark mode parity: the dark class flips the resolved surface tokens.
    const before = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return {
        surface: root.getPropertyValue('--surface-primary').trim(),
        text: root.getPropertyValue('--text-primary').trim(),
      };
    });
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    const after = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return {
        surface: root.getPropertyValue('--surface-primary').trim(),
        text: root.getPropertyValue('--text-primary').trim(),
      };
    });
    expect(after.surface).not.toBe(before.surface);
    expect(after.text).not.toBe(before.text);

    await testInfo.attach('ui-kit-dark.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });

  test('catalogue has no horizontal overflow on a 390px mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/ui-kit');
    const kit = page.getByTestId('ui-kit-view');
    await expect(kit).toBeVisible();

    await expect(kit.getByRole('heading', { level: 1, name: 'UI Kit' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(await blockingViolations(page)).toEqual([]);
  });
});
