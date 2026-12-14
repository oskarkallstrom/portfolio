// AC-15 and AC-17: no tracking, and the privacy note.
import { expect, test, type Page } from '@playwright/test';
import { PAGES, frontMatterField, storageEntries } from './helpers';
import { SCENE_PAGE, sceneCanvas, waitForFirstFrame } from './scene-helpers';

/** Service workers and Cache Storage, which the site never uses. */
async function workersAndCaches(page: Page) {
  return page.evaluate(async () => ({
    serviceWorkers: 'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0,
    caches: 'caches' in window ? (await caches.keys()).length : 0,
  }));
}

test('no tracking', async ({ page, context, baseURL }) => {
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
    expect(await storageEntries(page), `no browser storage on ${name}`).toEqual({
      local: [],
      session: [],
      indexedDB: 0,
    });
    expect(await workersAndCaches(page), `no service worker or Cache Storage on ${name}`).toEqual({
      serviceWorkers: 0,
      caches: 0,
    });
  }

  // About with the live scene forced on: after its first frame, and scrolled to the end, where the head model loads.
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(sceneCanvas(page), 'the head model is on the figure').toHaveAttribute('data-head', 'model', {
    timeout: 60_000,
  });
  await page.waitForTimeout(2000);
  await page.waitForLoadState('networkidle');
  expect(
    headModels.map((url) => new URL(url).origin),
    'the head model, once, from the site itself',
  ).toEqual([origin]);
  await expect(page.locator('script[src]'), 'no script files on About with the scene').toHaveCount(0);
  expect(await storageEntries(page), 'no browser storage with the scene').toEqual({
    local: [],
    session: [],
    indexedDB: 0,
  });
  expect(await workersAndCaches(page), 'no service worker or Cache Storage with the scene').toEqual({
    serviceWorkers: 0,
    caches: 0,
  });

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
  const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  expect(text, 'says no cookies are used').toMatch(/uses no cookies/);
  expect(text, 'says there are no visitor stats').toMatch(/no analytics: it doesn't count or track its visitors/);
  expect(text, 'names no stats service').not.toMatch(/Web Analytics|Google Analytics|Plausible|Matomo|Fathom/);

  // Hosting: who, what they see, why (the legal basis), no logs, on whose behalf, and the transfer to the US.
  expect(text, 'says who hosts the site').toMatch(/Cloudflare hosts this site/);
  expect(text, 'says the host sees the IP address').toMatch(
    /request shows them your IP address, which counts as personal data/,
  );
  expect(text, 'gives the purpose').toMatch(/used to deliver the page to you and to keep the service secure/);
  expect(text, 'gives the legal basis').toMatch(/legitimate interest .*Article 6\(1\)\(f\) of the GDPR/);
  expect(text, 'says the site keeps no request logs').toMatch(/keeps no logs of the requests/);
  expect(text, "names Cloudflare as working on the site's behalf").toMatch(
    /on the site's behalf, under its data processing terms/,
  );
  expect(text, 'names the transfer to the US and its safeguard').toMatch(
    /United States; for that it relies on the EU–US Data Privacy Framework/,
  );
  await expect(
    page.locator('main a[href="https://www.cloudflare.com/privacypolicy/"]'),
    'links to Cloudflare privacy policy',
  ).toBeVisible();

  // What the 3D background reads, that it stays in the browser, and the one trace: which of the site's files load.
  for (const item of [
    'WebGL 2',
    "window's size",
    'pixel density',
    'refresh rate',
    'memory and processor cores',
    'touch',
    'less motion',
    'save data',
    'local date',
    'mouse pointer',
  ]) {
    expect(text, `says the background reads: ${item}`).toContain(item);
  }
  expect(text, 'says none of it leaves the browser').toMatch(
    /read and used only in your browser: none of it is sent anywhere or stored/,
  );
  expect(text, 'names the one trace').toMatch(
    /The only trace is which of this site's own files your browser downloads/,
  );

  // The theme: the device setting by default, then the entry: what it is, that it isn't sent, and how long it stays.
  expect(text, 'says the device setting is the default').toMatch(/follows your device's light or dark setting/);
  expect(text, 'explains the theme entry').toMatch(/saves your choice under the name "theme" in its local storage/);
  expect(text, 'says the entry stays in the browser').toMatch(/never sent to this site or anyone else/);
  expect(text, 'says how long the theme entry stays').toMatch(/kept until you remove it/);

  // The visitor's rights, the right to complain to IMY, and who is responsible.
  for (const right of ['ask what personal data', 'corrected', 'erased', 'restricted', 'object']) {
    expect(text, `names the right: ${right}`).toContain(right);
  }
  await expect(
    page.locator('main a[href="https://www.imy.se/"]'),
    'links to IMY, where visitors can complain',
  ).toBeVisible();
  // The sentence reads as written. Until 2026-12-14 it read "… IMY) atimy.se": the link started a new line in the
  // source, and Astro drops a line break between text and a tag.
  expect(text, 'a space between "at" and the link to IMY').toContain('(Integritetsskyddsmyndigheten, IMY) at imy.se.');
  const owner = frontMatterField('src/content/profile.md', 'name');
  expect(text, 'names the controller').toContain(
    `This site is run by ${owner}, who is responsible for the personal data it handles (the data controller)`,
  );
  const email = frontMatterField('src/content/profile.md', 'email');
  await expect(
    page.locator(`main a[href="mailto:${email}"]`),
    "gives the owner's address for privacy questions",
  ).toBeVisible();
});
