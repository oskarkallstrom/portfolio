// AC-9: the 404 page.
import { expect, test } from '@playwright/test';

test('unknown address shows 404 page', async ({ page }) => {
  const response = await page.goto('/no-such-page/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page.locator('main a[href="/"]')).toBeVisible();
});
