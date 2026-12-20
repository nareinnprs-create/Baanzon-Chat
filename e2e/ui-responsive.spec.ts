import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page, TestInfo } from '@playwright/test';

/**
 * P6/U27/U28 responsive, reduced-motion, touch-target, keyboard and axe
 * verification for every public route, at mobile / tablet / desktop widths.
 * Runs against the local stub server with no credentials.
 */

type PublicRoute = {
  path: string;
  name: string;
  heading: RegExp;
  expectedPath?: RegExp;
};

const PUBLIC_ROUTES: PublicRoute[] = [
  {
    path: '/',
    name: 'landing',
    heading: /Ask anything/,
    expectedPath: /\/welcome(\?|$)/,
  },
  { path: '/login', name: 'login', heading: /Welcome back/ },
  { path: '/register', name: 'register', heading: /Create your account/ },
  { path: '/plans', name: 'plans', heading: /Free to start/ },
  { path: '/lucky-draw-rules', name: 'lucky draw rules', heading: /Official rules/ },
  { path: '/forgot-password', name: 'forgot password', heading: /Reset your password/ },
  { path: '/reset-password', name: 'reset password', heading: /Reset your password/ },
  { path: '/privacy', name: 'privacy', heading: /privacy/i },
  { path: '/terms', name: 'terms', heading: /terms/i },
];

const BREAKPOINTS = [
  { name: 'mobile', width: 390, height: 844, axe: true },
  { name: 'tablet', width: 768, height: 1024, axe: false },
  { name: 'desktop', width: 1280, height: 900, axe: true },
];

/** WCAG 2.0/2.1/2.2 A + AA rule tags. */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.describe.configure({ timeout: 120_000 });

async function settleAnimations(page: Page) {
  await page.waitForFunction(
    () => document.getAnimations().every((animation) => animation.playState !== 'running'),
    undefined,
    { timeout: 8_000 },
  );
}

async function openPublicRoute(page: Page, route: PublicRoute) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(route.path);
  if (route.expectedPath) {
    await expect(page, `${route.path} should resolve to ${route.expectedPath}`).toHaveURL(
      route.expectedPath,
      { timeout: 15_000 },
    );
  }
  const heading = page.getByRole('heading', { level: 1, name: route.heading }).first();
  try {
    await expect(heading).toBeVisible({ timeout: 10_000 });
  } catch {
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim().slice(0, 200);
    throw new Error(
      `${route.path} did not render a public page with an h1 matching ${route.heading}. Body: "${body}"`,
    );
  }
  await settleAnimations(page);
}

async function expectReducedMotion(page: Page) {
  const reduced = await page.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  expect(reduced, 'prefers-reduced-motion: reduce should be active').toBe(true);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const innerWidth = window.innerWidth;
    const offenders = Array.from(document.querySelectorAll<HTMLElement>('body *'))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden') {
          return false;
        }
        return rect.right > innerWidth + 1 && rect.left < innerWidth;
      })
      .slice(0, 5)
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')}`,
      );
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth, offenders };
  });
  expect(
    overflow.scrollWidth,
    `${label}: horizontal overflow (scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth}, offenders=${overflow.offenders.join(', ')})`,
  ).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

async function expectNoBlockingAxeViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const blocking = results.violations
    .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.length,
      targets: violation.nodes.slice(0, 3).map((node) => node.target.join(' ')),
    }));
  expect(blocking, `${label}: WCAG A/AA critical/serious axe violations`).toEqual([]);
}

async function expectMinTouchTargets(locator: Locator, label: string, min = 44) {
  const count = await locator.count();
  expect(count, `${label}: expected at least one visible control`).toBeGreaterThan(0);
  const failures: string[] = [];
  for (let i = 0; i < count; i++) {
    const control = locator.nth(i);
    if (!(await control.isVisible())) {
      continue;
    }
    const box = await control.boundingBox();
    if (!box) {
      continue;
    }
    const text = (
      (await control.getAttribute('aria-label')) ??
      (await control.innerText().catch(() => '')) ??
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    if (box.width < min || box.height < min) {
      failures.push(`${text || 'control'} ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
  }
  expect(failures, `${label}: touch targets below ${min}px`).toEqual([]);
}

type TouchAuditRow = { tag: string; label: string; width: number; height: number };

async function auditTouchTargets(page: Page, testInfo: TestInfo, label: string) {
  const rows = await page.evaluate<TouchAuditRow[]>(() => {
    const selector =
      'a[href], button, summary, input:not([type="hidden"]), select, textarea, [role="button"], [role="radio"], [role="tab"]';
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (rect.width <= 1 && rect.height <= 1) {
          return false;
        }
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden'
        );
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        let width = rect.width;
        let height = rect.height;
        // A checkbox's effective tap area is its associated label, not the 16px box.
        if (el instanceof HTMLInputElement && el.type === 'checkbox' && el.id) {
          const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
          if (labelEl) {
            const labelRect = labelEl.getBoundingClientRect();
            width = Math.max(rect.right, labelRect.right) - Math.min(rect.left, labelRect.left);
            height = Math.max(rect.bottom, labelRect.bottom) - Math.min(rect.top, labelRect.top);
          }
        }
        return {
          tag: el.tagName.toLowerCase(),
          label: (
            el.getAttribute('aria-label') ||
            el.innerText ||
            el.getAttribute('name') ||
            el.getAttribute('href') ||
            el.id ||
            ''
          )
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 50),
          width: Math.round(width),
          height: Math.round(height),
        };
      });
  });
  const below44 = rows.filter((row) => row.width < 44 || row.height < 44);
  await testInfo.attach(`touch-target-audit-${label}.json`, {
    body: JSON.stringify({ total: rows.length, below44 }, null, 2),
    contentType: 'application/json',
  });
  testInfo.annotations.push({
    type: 'touch-target-audit',
    description: `${label}: ${below44.length}/${rows.length} interactive elements below 44px (full list attached)`,
  });
}

async function activeElementInfo(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const label = (el.getAttribute('aria-label') || el.innerText || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    return {
      tag: el.tagName,
      id: el.id,
      type: (el as HTMLInputElement).type ?? '',
      label,
      visible:
        rect.width > 1 &&
        rect.height > 1 &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight &&
        style.visibility !== 'hidden',
      focusRing:
        (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== 'none',
      descriptor:
        el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA'
          ? `${el.tagName}#${el.id}`
          : `${el.tagName}:${label}`,
    };
  });
}

test.describe('public routes responsive layout + axe', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const route of PUBLIC_ROUTES) {
    test(`${route.path} renders cleanly at mobile, tablet and desktop widths`, async ({ page }) => {
      for (const breakpoint of BREAKPOINTS) {
        await test.step(`${breakpoint.name} ${breakpoint.width}x${breakpoint.height}`, async () => {
          await page.setViewportSize({ width: breakpoint.width, height: breakpoint.height });
          await openPublicRoute(page, route);
          await expectReducedMotion(page);
          await expectNoHorizontalOverflow(page, `${route.path} @ ${breakpoint.name}`);
          if (breakpoint.axe) {
            await expectNoBlockingAxeViolations(page, `${route.path} @ ${breakpoint.name}`);
          }
        });
      }
    });
  }

  test('reduced motion leaves no running animations on public pages', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of PUBLIC_ROUTES.slice(0, 5)) {
      await openPublicRoute(page, route);
      await expectReducedMotion(page);
      const running = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((animation) => animation.playState === 'running')
          .map(
            (animation) => (animation as CSSAnimation).animationName || animation.constructor.name,
          ),
      );
      expect(running, `${route.path} should have no running animations`).toEqual([]);
    }
  });
});

test.describe('mobile touch targets', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });

  test('/welcome primary CTAs are at least 44px tall', async ({ page }, testInfo) => {
    await openPublicRoute(page, PUBLIC_ROUTES[0]);
    await auditTouchTargets(page, testInfo, 'welcome');
    await expectMinTouchTargets(
      page.locator('a.rounded-full'),
      '/welcome primary pill links (header + main CTAs)',
    );
  });

  test('/plans cycle controls and plan CTAs are at least 44px', async ({ page }, testInfo) => {
    await openPublicRoute(page, PUBLIC_ROUTES[3]);
    await auditTouchTargets(page, testInfo, 'plans');
    await expectMinTouchTargets(
      page.locator('main [role="radio"], main a.rounded-full'),
      '/plans cycle radios, plan CTAs and credit packs',
    );
  });

  test('/login primary controls are at least 44px', async ({ page }, testInfo) => {
    await openPublicRoute(page, PUBLIC_ROUTES[1]);
    await auditTouchTargets(page, testInfo, 'login');
    await expectMinTouchTargets(
      page.locator('main button, [data-testid^="language-first-"]'),
      '/login language choices, password visibility toggle and submit',
    );
  });

  test('/register primary controls are at least 44px', async ({ page }, testInfo) => {
    await openPublicRoute(page, PUBLIC_ROUTES[2]);
    await auditTouchTargets(page, testInfo, 'register');
    await expectMinTouchTargets(
      page.locator('main button, [data-testid^="language-first-"]'),
      '/register language choices, password visibility toggles and submit',
    );
  });

  test('/register consent checkbox has a 44px tap area via its label', async ({ page }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[2]);
    const label = page.locator('label[for="trainingConsent"]');
    await expect(label).toBeVisible();
    const box = await label.boundingBox();
    expect(box, 'consent label should have a bounding box').not.toBeNull();
    expect(
      Math.min(box?.width ?? 0, box?.height ?? 0),
      `consent checkbox tap area is ${Math.round(box?.width ?? 0)}x${Math.round(box?.height ?? 0)}`,
    ).toBeGreaterThanOrEqual(44);
  });

  test('/lucky-draw-rules header CTAs are at least 44px', async ({ page }, testInfo) => {
    await openPublicRoute(page, PUBLIC_ROUTES[4]);
    await auditTouchTargets(page, testInfo, 'lucky-draw-rules');
    await expectMinTouchTargets(
      page.locator('header a.rounded-full'),
      '/lucky-draw-rules header CTAs',
    );
  });
});

test.describe('keyboard and focus order', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });

  test('welcome skip link is first tab stop, visible on focus, and moves focus into main', async ({
    page,
  }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[0]);
    await expect(page.locator('main#main-content')).toHaveCount(1);

    await page.keyboard.press('Tab');
    const skip = page.locator(':focus');
    await expect(skip).toHaveText('Skip to content');
    const box = await skip.boundingBox();
    expect(box, 'skip link should be visible when focused').not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThan(44);
    expect(box?.height ?? 0).toBeGreaterThan(24);
    const focusRing = await skip.evaluate((el) => {
      const style = getComputedStyle(el);
      return (
        (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== 'none'
      );
    });
    expect(focusRing, 'skip link should show a visible focus indicator').toBe(true);

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main-content$/);
    await page.waitForTimeout(250);
    await page.keyboard.press('Tab');
    const focusInsideMain = await page.evaluate(
      () => !!document.activeElement && document.activeElement.closest('main') !== null,
    );
    expect(
      focusInsideMain,
      'activating "Skip to content" should move the next Tab stop into <main>',
    ).toBe(true);
  });

  test('welcome tab order is logical and every stop has a visible focus indicator', async ({
    page,
  }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[0]);
    const order: string[] = [];
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press('Tab');
      const info = await activeElementInfo(page);
      expect(info, `tab stop ${i + 1} should focus a visible control`).not.toBeNull();
      expect(info?.visible, `tab stop ${i + 1} (${info?.label}) should be in the viewport`).toBe(
        true,
      );
      expect(
        info?.focusRing,
        `tab stop ${i + 1} (${info?.label}) should show a visible focus indicator`,
      ).toBe(true);
      order.push(info?.label ?? '');
    }
    expect(order.slice(0, 6)).toEqual([
      'Skip to content',
      'Baanzon Chat home',
      'Sign in',
      'Start free',
      'Start free',
      'See pricing',
    ]);
  });

  test('welcome FAQ disclosure toggles with Enter and Space', async ({ page }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[0]);
    const details = page.locator('details').first();
    const summary = details.locator('summary');
    await summary.focus();
    await expect(details).not.toHaveAttribute('open', '');
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await page.keyboard.press('Space');
    await expect(details).not.toHaveAttribute('open', '');
  });

  test('language-first picker selects a language', async ({ page }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[1]);
    const picker = page.locator('[data-testid="language-first-select"]');
    await picker.selectOption('hi');
    await expect(picker).toHaveValue('hi');
    expect(await page.evaluate(() => window.localStorage.getItem('baanzon.languagePicked'))).toBe(
      'hi',
    );
  });

  test('login can be completed with the keyboard alone', async ({ page }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[1]);
    let reachedEmail = false;
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      if (await page.locator('#email').evaluate((el) => el === document.activeElement)) {
        reachedEmail = true;
        break;
      }
    }
    expect(reachedEmail, 'Tab should reach the email field').toBe(true);
    await page.keyboard.type('qa@example.com');
    await page.keyboard.press('Tab');
    await expect(page.locator('#password')).toBeFocused();
    await page.keyboard.type('secret123');
    await page.keyboard.press('Tab');
    const showSecret = page.locator(':focus');
    await expect(showSecret).toHaveAttribute('aria-label', 'Show secret');
    await page.keyboard.press('Enter');
    await expect(page.locator('#password')).toHaveAttribute('type', 'text');
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-testid="login-button"]')).toBeFocused();
  });

  test('login validation errors are announced and focus returns to email', async ({ page }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[1]);
    let onSubmit = false;
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      onSubmit = await page.evaluate(
        () => (document.activeElement as HTMLButtonElement | null)?.type === 'submit',
      );
      if (onSubmit) {
        break;
      }
    }
    expect(onSubmit, 'Tab should reach the submit button').toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Email is required')).toBeVisible();
    await expect(page.getByText('Password is required')).toBeVisible();
    await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#email')).toBeFocused();
  });

  test('register tab order covers every field, visibility toggle, consent and submit', async ({
    page,
  }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[2]);
    await page.locator('#name').focus();
    const expected = [
      'INPUT#name',
      'INPUT#username',
      'INPUT#email',
      'SELECT#phoneCountry',
      'INPUT#phoneNational',
      'INPUT#password',
      'BUTTON:Show secret',
      'INPUT#confirm_password',
      'BUTTON:Show secret',
      'INPUT#trainingConsent',
      'A:Privacy policy',
      'BUTTON:Submit registration',
      'A:Login',
    ];
    const actual: string[] = [];
    for (let i = 0; i < expected.length; i++) {
      const info = await activeElementInfo(page);
      actual.push(info?.descriptor ?? 'none');
      await page.keyboard.press('Tab');
    }
    expect(actual).toEqual(expected);

    await page.locator('#trainingConsent').focus();
    await expect(page.locator('#trainingConsent')).not.toBeChecked();
    await page.keyboard.press('Space');
    await expect(page.locator('#trainingConsent')).toBeChecked();
  });

  test('plans pricing cycle is operable with Space and updates prices', async ({ page }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[3]);
    const monthly = page.getByRole('radio', { name: 'Monthly' });
    const yearly = page.getByRole('radio', { name: 'Yearly' });
    await expect(monthly).toHaveAttribute('aria-checked', 'true');
    await monthly.focus();
    await page.keyboard.press('Tab');
    await expect(yearly).toBeFocused();
    await page.keyboard.press('Space');
    await expect(yearly).toHaveAttribute('aria-checked', 'true');
    await expect(monthly).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('main')).toContainText('₹2,990');
  });

  test('plans pricing radiogroup supports arrow-key navigation (WAI-ARIA radio pattern)', async ({
    page,
  }) => {
    await openPublicRoute(page, PUBLIC_ROUTES[3]);
    const monthly = page.getByRole('radio', { name: 'Monthly' });
    const yearly = page.getByRole('radio', { name: 'Yearly' });
    await monthly.focus();
    await page.keyboard.press('ArrowRight');
    await expect(yearly).toHaveAttribute('aria-checked', 'true');
  });
});
