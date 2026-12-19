import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Mobile-viewport, reduced-motion and keyboard QA for the public routes.
 * Runs against the local stub server with no credentials; authenticated routes
 * (voice, data lab, prompt lab, search) are covered by unit tests instead.
 */
test.describe('mobile + reduced motion accessibility', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });

  const routes: Array<{ path: string; heading: RegExp; level?: number }> = [
    { path: '/', heading: /Ask anything/, level: 1 },
    { path: '/login', heading: /Welcome back/ },
    { path: '/register', heading: /Create your account/ },
    { path: '/plans', heading: /Free to start/ },
  ];

  for (const route of routes) {
    test(`${route.path} has no horizontal overflow and no critical a11y violations on mobile`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(route.path);
      const heading = page.getByRole('heading', { name: route.heading });
      await expect(heading.first()).toBeVisible();
      expect(
        await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches),
      ).toBe(true);
      await page.waitForFunction(() =>
        document.getAnimations().every((animation) => animation.playState !== 'running'),
      );

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const blocking = results.violations
        .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
        .map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          nodes: violation.nodes.length,
        }));
      expect(blocking).toEqual([]);
    });
  }

  test('login form is operable with the keyboard alone', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    const email = page.locator('input#email');
    await email.focus();
    await page.keyboard.type('qa@example.com');
    await page.keyboard.press('Tab');

    const active = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return {
        tag: el?.tagName ?? '',
        type: (el as HTMLInputElement | null)?.type ?? '',
        id: el?.id ?? '',
      };
    });
    expect(active.tag).not.toBe('BODY');
    expect(active.id === 'email' && active.type === 'email').toBe(false);
    await expect(email).toHaveValue('qa@example.com');
  });
});
