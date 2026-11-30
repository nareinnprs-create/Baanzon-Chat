import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Public entry smoke: an unauthenticated visitor lands on the marketing page,
 * not the login wall. `/` resolves to `/welcome` through the auth redirect, so
 * the first assertion is that redirect rather than a direct visit.
 */
test.describe('landing page', () => {
  test('renders the public landing with no critical accessibility violations', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/welcome(\?|$)/);
    await expect(page.getByRole('heading', { level: 1, name: /Ask anything/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start free' }).first()).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const critical = results.violations
      .filter((violation) => violation.impact === 'critical')
      .map((violation) => ({ id: violation.id, nodes: violation.nodes.length }));

    expect(critical).toEqual([]);
  });

  test('public pricing renders with no critical accessibility violations', async ({ page }) => {
    await page.goto('/plans');

    await expect(page.getByRole('heading', { level: 1, name: /Free to start/ })).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const critical = results.violations
      .filter((violation) => violation.impact === 'critical')
      .map((violation) => ({ id: violation.id, nodes: violation.nodes.length }));

    expect(critical).toEqual([]);
  });

  test('registration renders with no critical accessibility violations', async ({ page }) => {
    await page.goto('/register');

    await expect(page.getByRole('heading', { name: /Create your account/ })).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const critical = results.violations
      .filter((violation) => violation.impact === 'critical')
      .map((violation) => ({ id: violation.id, nodes: violation.nodes.length }));

    expect(critical).toEqual([]);
  });

  test('login still renders from a deep link with no critical violations', async ({ page }) => {
    await page.goto('/login');

    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.locator('input#email')).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const critical = results.violations
      .filter((violation) => violation.impact === 'critical')
      .map((violation) => ({ id: violation.id, nodes: violation.nodes.length }));

    expect(critical).toEqual([]);
  });
});
