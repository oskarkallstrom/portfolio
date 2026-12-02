// AC-16, plus the edge case "an ad blocker blocks the analytics beacon".
// Runs against a build with PUBLIC_CF_ANALYTICS_TOKEN=test-token: `npm run test:analytics`.
import { expect, test } from '@playwright/test';
import { BEACON_SRC, PAGES, storageEntries } from './helpers';

test('beacon present, still no cookies', async ({ page, context }) => {
  // Let the beacon script load, but don't send test page views to Cloudflare.
  await context.route('**/cdn-cgi/rum**', (route) => route.abort());

  for (const { name, path } of PAGES) {
    await page.goto(path);
    const beacon = page.locator(`script[src="${BEACON_SRC}"]`);
    await expect(beacon, `one beacon on ${name}`).toHaveCount(1);
    const config = JSON.parse((await beacon.getAttribute('data-cf-beacon')) ?? '{}');
    expect(config.token, `beacon token on ${name}`).toBe('test-token');
    await expect(page.locator('script[src]'), `no other external scripts on ${name}`).toHaveCount(1);

    await page.waitForLoadState('load');
    expect(await storageEntries(page), `no browser storage on ${name}`).toEqual({ local: [], session: [], indexedDB: 0 });
  }
  expect(await context.cookies(), 'no cookies').toEqual([]);
});

test('site works when the beacon is blocked', async ({ page, context }) => {
  await context.route('https://static.cloudflareinsights.com/**', (route) => route.abort('blockedbyclient'));
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'CV', exact: true }).click();
  await expect(page).toHaveURL(/\/cv\/$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Experience' })).toBeVisible();
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
