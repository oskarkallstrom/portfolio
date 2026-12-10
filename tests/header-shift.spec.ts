// AC-13: no layout shift from the theme switch while a page loads. On the live site the analytics beacon, a deferred
// script, holds back DOMContentLoaded, so the page is often drawn before it. When the switch appeared only at
// DOMContentLoaded, the header grew, wrapped to a second row at 388–455 px wide and pushed the page down 48 px: a layout
// shift of 0.27 in Lighthouse's mobile run (412 × 823), which cost 13 points of its performance score.
//
// Here a deferred script of the test's own, held until the test lets it go, plays the beacon's part.
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './helpers';

const HELD_SCRIPT = '/__held-deferred-script.js';

/** Adds a deferred script to every page and holds its download until the test lets it go, so DOMContentLoaded waits
 *  while the page is already drawn. Call `hold()` before each page load; it returns the function that lets it go. Also
 *  records whether DOMContentLoaded has fired and adds up the page's layout shifts. */
async function holdDomContentLoaded(page: Page) {
  let released = Promise.resolve();
  await page.route(HELD_SCRIPT, async (route) => {
    await released;
    await route.fulfill({ contentType: 'text/javascript', body: '' });
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    const html = (await response.text()).replace('</body>', `<script defer src="${HELD_SCRIPT}"></script></body>`);
    await route.fulfill({ response, body: html });
  });
  await page.addInitScript(() => {
    const state = { domContentLoaded: false, shift: 0 };
    (window as unknown as { __loadState: typeof state }).__loadState = state;
    document.addEventListener('DOMContentLoaded', () => (state.domContentLoaded = true));
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
        if (!entry.hadRecentInput) state.shift += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return {
    hold() {
      let release = () => {};
      released = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
  };
}

const loadState = (page: Page) =>
  page.evaluate(() => (window as unknown as { __loadState: { domContentLoaded: boolean; shift: number } }).__loadState);

/** Waits until the browser has drawn two more frames. */
const frames = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

const box = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });

for (const scheme of ['light', 'dark'] as const) {
  test(`theme switch is in place from the first paint (${scheme} device)`, async ({ browser, baseURL }) => {
    for (const width of [360, 412, 1280]) {
      const context = await browser.newContext({ baseURL, colorScheme: scheme, viewport: { width, height: 823 } });
      const page = await context.newPage();
      const loading = await holdDomContentLoaded(page);
      for (const { name, path } of PAGES) {
        const label = `${name} at ${width} px`;
        const release = loading.hold();
        await page.goto(path, { waitUntil: 'commit' });
        await expect(page.locator('#main h1')).toBeVisible();
        await frames(page);
        expect((await loadState(page)).domContentLoaded, `${label}: DOMContentLoaded is held back`).toBe(false);

        const toggle = page.locator('[data-theme-toggle]');
        expect.soft(await toggle.isVisible(), `${label}: the switch shows before DOMContentLoaded`).toBe(true);
        const before = { header: await box(page, '.site-header'), main: await box(page, 'main'), knob: await box(page, '.theme-toggle__knob') };

        release();
        await page.waitForFunction(() => (window as unknown as { __loadState: { domContentLoaded: boolean } }).__loadState.domContentLoaded);
        await frames(page);
        const after = { header: await box(page, '.site-header'), main: await box(page, 'main'), knob: await box(page, '.theme-toggle__knob') };

        expect.soft(after.header, `${label}: the header keeps its size`).toEqual(before.header);
        expect.soft(after.main, `${label}: the page doesn't move`).toEqual(before.main);
        expect.soft(after.knob, `${label}: the knob already shows the ${scheme} theme`).toEqual(before.knob);
        await expect.soft(toggle).toHaveAttribute('aria-pressed', String(scheme === 'dark'));
        expect.soft((await loadState(page)).shift, `${label}: no layout shift`).toBe(0);
      }
      await context.close();
    }
  });
}

test('theme switch works before DOMContentLoaded', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const release = (await holdDomContentLoaded(page)).hold();
  await page.goto('/', { waitUntil: 'commit' });
  const toggle = page.getByRole('button', { name: 'Dark theme' });
  await expect(toggle).toBeVisible();
  expect((await loadState(page)).domContentLoaded, 'DOMContentLoaded is held back').toBe(false);
  await toggle.click();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  release();
});
