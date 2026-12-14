// AC-23: the site works with JavaScript turned off.
import { expect, test } from '@playwright/test';
import { PAGES, isDark } from './helpers';

test('site works without JavaScript', async ({ browser, baseURL }) => {
  for (const scheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: scheme, baseURL });
    const page = await context.newPage();
    for (const { name, path } of PAGES) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await isDark(page), `${name} follows the ${scheme} device setting`).toBe(scheme === 'dark');
      await expect(page.locator('[data-theme-toggle]'), `switch hidden on ${name}`).toBeHidden();
    }
    await context.close();
  }

  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('link', { name: 'CV', exact: true }).click();
  await expect(page).toHaveURL(/\/cv\/$/);
  const pdf = await page.request.get(
    (await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href')) ?? '',
  );
  expect(pdf.status()).toBe(200);
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  await context.close();
});
