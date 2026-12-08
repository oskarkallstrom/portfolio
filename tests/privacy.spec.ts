// AC-15 and AC-17: no tracking without a token, and the privacy note.
import { expect, test } from '@playwright/test';
import { PAGES, storageEntries } from './helpers';

test('no tracking without token', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL ?? '').origin;
  const otherOrigins: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('data:') && new URL(url).origin !== origin) otherOrigins.push(url);
  });

  for (const { name, path } of PAGES) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.locator('script[src]'), `no external scripts on ${name}`).toHaveCount(0);
    expect(await storageEntries(page), `no browser storage on ${name}`).toEqual({ local: [], session: [], indexedDB: 0 });
  }
  expect(otherOrigins, 'no requests to other sites').toEqual([]);
  expect(await context.cookies(), 'no cookies').toEqual([]);
});

test('privacy note is linked and complete', async ({ page }) => {
  for (const { name, path } of PAGES) {
    await page.goto(path);
    await expect(page.locator('body > footer a[href="/privacy/"]'), `privacy link in footer on ${name}`).toBeVisible();
  }

  await page.goto('/privacy/');
  const text = await page.locator('main').innerText();
  expect(text).toContain('Cloudflare Web Analytics');
  expect(text, 'says what the stats collect').toMatch(/What Cloudflare collects/);
  for (const item of ['address of the page', "site's domain", 'referrer', 'browser', 'operating system', 'device type', 'country', 'how you opened the page', 'how quickly it loaded']) {
    expect(text, `lists "${item}"`).toContain(item);
  }
  expect(text, 'says no cookies are used').toMatch(/uses no cookies/);
  expect(text, 'says how long Cloudflare keeps the records').toMatch(/7 days/);
  await expect(page.locator('main a[href="https://www.cloudflare.com/privacypolicy/"]'), 'links to Cloudflare privacy policy').toBeVisible();
  expect(text, 'says who hosts the site').toMatch(/Cloudflare also hosts this site/);
  expect(text, 'says the host sees the IP address').toMatch(/request shows them your IP address/);
  expect(text, 'says the site keeps no request logs').toMatch(/keeps no logs of\s+the requests/);
  expect(text, 'explains the theme entry').toMatch(/"theme"/);
});
