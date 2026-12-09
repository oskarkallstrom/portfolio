// AC-15 and AC-17: no tracking without a token, and the privacy note.
import { expect, test, type Page } from '@playwright/test';
import { PAGES, storageEntries } from './helpers';
import { SCENE_PAGE, sceneCanvas, waitForFirstFrame } from './scene-helpers';

/** Service workers and Cache Storage, which the site never uses. */
async function workersAndCaches(page: Page) {
  return page.evaluate(async () => ({
    serviceWorkers: 'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0,
    caches: 'caches' in window ? (await caches.keys()).length : 0,
  }));
}

test('no tracking without token', async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  const origin = new URL(baseURL ?? '').origin;
  const otherOrigins: string[] = [];
  const headModels: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('data:') && new URL(url).origin !== origin) otherOrigins.push(url);
    if (/\/_astro\/head\.[\w-]+\.glb$/.test(url)) headModels.push(url);
  });

  for (const { name, path } of PAGES) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.locator('script[src]'), `no external scripts on ${name}`).toHaveCount(0);
    expect(await storageEntries(page), `no browser storage on ${name}`).toEqual({ local: [], session: [], indexedDB: 0 });
    expect(await workersAndCaches(page), `no service worker or Cache Storage on ${name}`).toEqual({ serviceWorkers: 0, caches: 0 });
  }

  // About with the live scene forced on: after its first frame, and scrolled to the end, where the head model loads.
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(sceneCanvas(page), 'the head model is on the figure').toHaveAttribute('data-head', 'model', { timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.waitForLoadState('networkidle');
  expect(headModels.map((url) => new URL(url).origin), 'the head model, once, from the site itself').toEqual([origin]);
  await expect(page.locator('script[src]'), 'no script files on About with the scene').toHaveCount(0);
  expect(await storageEntries(page), 'no browser storage with the scene').toEqual({ local: [], session: [], indexedDB: 0 });
  expect(await workersAndCaches(page), 'no service worker or Cache Storage with the scene').toEqual({ serviceWorkers: 0, caches: 0 });

  expect(otherOrigins, 'no requests to other sites').toEqual([]);
  expect(await context.cookies(), 'no cookies').toEqual([]);
  expect(context.serviceWorkers(), 'no service workers').toEqual([]);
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
