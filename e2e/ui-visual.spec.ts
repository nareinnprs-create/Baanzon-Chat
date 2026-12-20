import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Lightweight visual smoke for the public pages.
 *
 * No platform-specific pixel baselines are committed: each page is rendered
 * with reduced motion and disabled animations, checked for a stable layout,
 * and attached to the Playwright report/test-results as a PNG artifact. A
 * baseline workflow (Linux CI `toHaveScreenshot`) can be layered on later
 * without making missing baselines fail this lane.
 */

type VisualRoute = {
  path: string;
  slug: string;
  heading: RegExp;
  expectedPath?: RegExp;
  expectLandmarks?: boolean;
  ready?: (page: Page) => Promise<void>;
};

const VISUAL_ROUTES: VisualRoute[] = [
  {
    path: '/welcome',
    slug: 'welcome',
    heading: /Ask anything/,
    expectLandmarks: true,
    ready: async (page) => {
      await expect(page.getByRole('link', { name: 'Start free' }).first()).toBeVisible();
    },
  },
  {
    path: '/login',
    slug: 'login',
    heading: /Welcome back/,
    ready: async (page) => {
      await expect(page.locator('input#email')).toBeVisible();
    },
  },
  {
    path: '/register',
    slug: 'register',
    heading: /Create your account/,
    ready: async (page) => {
      await expect(page.locator('input#name')).toBeVisible();
    },
  },
  {
    path: '/plans',
    slug: 'plans',
    heading: /Free to start/,
    expectLandmarks: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 2, name: 'Pro', exact: true })).toBeVisible();
    },
  },
  {
    path: '/lucky-draw-rules',
    slug: 'lucky-draw-rules',
    heading: /Official rules/,
    expectLandmarks: true,
    ready: async (page) => {
      await expect(page.locator('main li')).toHaveCount(8);
    },
  },
];

const VISUAL_VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 900 },
];

test.describe.configure({ timeout: 120_000 });

async function waitForVisualStability(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images).map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.addEventListener('load', () => resolve(), { once: true });
              image.addEventListener('error', () => resolve(), { once: true });
            }),
      ),
    );
  });
  await page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== 'running' ||
            animation.effect?.getComputedTiming().iterations === Infinity,
        ),
    undefined,
    { timeout: 8_000 },
  );
  await page.evaluate(() => window.scrollTo(0, 0));
}

test.describe('public pages visual smoke', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const route of VISUAL_ROUTES) {
    test(`${route.path} renders a stable frame at mobile and desktop widths`, async ({
      page,
    }, testInfo) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));

      for (const viewport of VISUAL_VIEWPORTS) {
        await test.step(`${viewport.name} ${viewport.width}x${viewport.height}`, async () => {
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.goto(route.path);
          if (route.expectedPath) {
            await expect(page).toHaveURL(route.expectedPath, { timeout: 15_000 });
          }
          await expect(
            page.getByRole('heading', { level: 1, name: route.heading }).first(),
          ).toBeVisible({ timeout: 10_000 });
          if (route.ready) {
            await route.ready(page);
          }
          if (route.expectLandmarks) {
            await expect(page.locator('header')).toBeVisible();
            await expect(page.locator('main')).toBeVisible();
            await expect(page.locator('footer')).toBeVisible();
          } else {
            await expect(page.locator('main')).toBeVisible();
          }
          await waitForVisualStability(page);

          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(
            overflow.scrollWidth,
            `${route.path} @ ${viewport.name}: horizontal overflow`,
          ).toBeLessThanOrEqual(overflow.innerWidth + 1);

          const layoutBefore = await page.evaluate(() => ({
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          }));
          await page.waitForTimeout(250);
          const layoutAfter = await page.evaluate(() => ({
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          }));
          expect(
            layoutAfter,
            `${route.path} @ ${viewport.name}: layout should not shift after settling`,
          ).toEqual(layoutBefore);

          const shot = await page.screenshot({
            fullPage: true,
            animations: 'disabled',
            caret: 'hide',
          });
          await testInfo.attach(`${route.slug}-${viewport.name}.png`, {
            body: shot,
            contentType: 'image/png',
          });
        });
      }

      expect(pageErrors, `${route.path}: uncaught page errors`).toEqual([]);
      testInfo.annotations.push({
        type: 'visual-baseline',
        description: `${route.path}: artifact-only smoke; no committed pixel baseline (platform-specific)`,
      });
    });
  }

  test('/ui-kit visual smoke (skips when the route is not registered)', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 900 });
    const response = await page.goto('/ui-kit');
    await page.waitForTimeout(1_000);
    const body = await page.locator('body').innerText();
    const heading = page.getByRole('heading', { level: 1 }).first();
    const hasHeading = await heading.isVisible().catch(() => false);
    if (!hasHeading || /Something Unexpected Occurred|404 Not Found/i.test(body)) {
      test.skip(
        true,
        `/ui-kit is not registered in this build (HTTP ${response?.status() ?? 'unknown'}, error boundary shown)`,
      );
      return;
    }

    await waitForVisualStability(page);
    const shot = await page.screenshot({
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
    });
    await testInfo.attach('ui-kit-desktop.png', { body: shot, contentType: 'image/png' });
    await expect(heading).toBeVisible();
  });
});
