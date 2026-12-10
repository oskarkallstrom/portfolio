// AC-13: no layout shift from the theme switch while a page loads. The switch used to be hidden in the HTML and shown
// at DOMContentLoaded. Chrome sometimes draws the page before it has read all of the HTML: it draws the part it has
// (the header) and reads on. Then the switch appeared after the first paint, the header grew, wrapped onto a second row
// at 388–455 px wide and pushed the page down 48 px: a layout shift of 0.27 in Lighthouse's mobile run (412 × 823) on
// the owner's laptop, which cost 13 points of its performance score, seen in 1 of 6 runs on the live site.
//
// The tests make both cases happen every time, with a script of their own that the test holds until it lets it go:
// - "parse": a parser-blocking script right after the header, so the page is drawn while the browser still reads the
//   HTML (the case on the live site). Only the CSS can show the switch then.
// - "DOMContentLoaded": a deferred script at the end of the body, as the analytics beacon will be once its token is set,
//   so the page is drawn and parsed while DOMContentLoaded waits.
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './helpers';

const HELD_SCRIPT = '/__held-script.js';

type Hold = 'parse' | 'DOMContentLoaded';

/** Adds the held script to every page, and records whether DOMContentLoaded has fired and the page's layout shifts.
 *  Call `hold()` before each page load; it returns the function that lets the script go. */
async function holdLoading(page: Page, mode: Hold) {
  let released = Promise.resolve();
  await page.route(HELD_SCRIPT, async (route) => {
    await released;
    await route.fulfill({ contentType: 'text/javascript', body: '' });
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    const html = await response.text();
    const held =
      mode === 'parse'
        ? html.replace('</header>', `</header><script src="${HELD_SCRIPT}"></script>`)
        : html.replace('</body>', `<script defer src="${HELD_SCRIPT}"></script></body>`);
    expect(held, 'the held script is in the page').not.toBe(html);
    await route.fulfill({ response, body: held });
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
  page.evaluate(() => ({
    ...(window as unknown as { __loadState: { domContentLoaded: boolean; shift: number } }).__loadState,
    readyState: document.readyState,
  }));

const domContentLoaded = (page: Page) =>
  page.waitForFunction(() => (window as unknown as { __loadState: { domContentLoaded: boolean } }).__loadState.domContentLoaded);

/** Waits until the browser has drawn two more frames. */
const frames = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

const box = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });

/** Which side of its track the knob is on: right shows the dark theme. */
const knobSide = (page: Page) =>
  page.locator('.theme-toggle__track').evaluate((track) => {
    const knob = track.querySelector('.theme-toggle__knob')!.getBoundingClientRect();
    const { left, width } = track.getBoundingClientRect();
    return knob.left + knob.width / 2 > left + width / 2 ? 'dark' : 'light';
  });

for (const mode of ['parse', 'DOMContentLoaded'] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`theme switch is in place from the first paint (${scheme} device, ${mode} held)`, async ({ browser, baseURL }) => {
      for (const width of [360, 412, 1280]) {
        const context = await browser.newContext({ baseURL, colorScheme: scheme, viewport: { width, height: 823 } });
        const page = await context.newPage();
        const loading = await holdLoading(page, mode);
        for (const { name, path } of PAGES) {
          const label = `${name} at ${width} px`;
          const release = loading.hold();
          await page.goto(path, { waitUntil: 'commit' });
          await expect(page.locator(mode === 'parse' ? '.site-header' : '#main h1')).toBeVisible();
          await frames(page);
          const held = await loadState(page);
          if (mode === 'parse') expect(held.readyState, `${label}: the browser is still reading the HTML`).toBe('loading');
          else expect(held.domContentLoaded, `${label}: DOMContentLoaded is held back`).toBe(false);

          const toggle = page.locator('[data-theme-toggle]');
          expect.soft(await toggle.isVisible(), `${label}: the switch shows`).toBe(true);
          expect.soft(await knobSide(page), `${label}: the knob shows the ${scheme} theme`).toBe(scheme);
          if (mode === 'DOMContentLoaded') {
            // The page is parsed: the switch's state for screen readers is set without waiting for DOMContentLoaded.
            await expect.soft(toggle, `${label}: aria-pressed is set once the page is parsed`).toHaveAttribute('aria-pressed', String(scheme === 'dark'));
          }
          const before = { header: await box(page, '.site-header'), knob: await box(page, '.theme-toggle__knob') };
          const mainBefore = mode === 'DOMContentLoaded' ? await box(page, 'main') : null;

          release();
          await domContentLoaded(page);
          await frames(page);
          expect.soft(await box(page, '.site-header'), `${label}: the header keeps its size`).toEqual(before.header);
          expect.soft(await box(page, '.theme-toggle__knob'), `${label}: the knob doesn't move`).toEqual(before.knob);
          if (mainBefore) expect.soft(await box(page, 'main'), `${label}: the page doesn't move`).toEqual(mainBefore);
          await expect.soft(toggle).toHaveAttribute('aria-pressed', String(scheme === 'dark'));
          expect.soft((await loadState(page)).shift, `${label}: no layout shift`).toBe(0);
        }
        await context.close();
      }
    });
  }
}

test('the knob shows a saved choice from the first paint', async ({ browser, baseURL }) => {
  for (const [scheme, saved] of [['light', 'dark'], ['dark', 'light']] as const) {
    const context = await browser.newContext({ baseURL, colorScheme: scheme, viewport: { width: 412, height: 823 } });
    await context.addInitScript((theme) => localStorage.setItem('theme', theme), saved);
    const page = await context.newPage();
    const release = (await holdLoading(page, 'parse')).hold();
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('.site-header')).toBeVisible();
    await frames(page);
    expect((await loadState(page)).readyState).toBe('loading');
    expect(await knobSide(page), `saved ${saved} on a ${scheme} device, before the page is read`).toBe(saved);
    release();
    await domContentLoaded(page);
    await expect(page.locator('[data-theme-toggle]')).toHaveAttribute('aria-pressed', String(saved === 'dark'));
    await context.close();
  }
});

test('theme switch works before the page has loaded', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const release = (await holdLoading(page, 'parse')).hold();
  await page.goto('/', { waitUntil: 'commit' });
  const toggle = page.getByRole('button', { name: 'Dark theme' });
  await expect(toggle).toBeVisible();
  expect((await loadState(page)).readyState, 'the browser is still reading the HTML').toBe('loading');
  await toggle.click();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  // The knob slides over 0.3 s.
  await expect.poll(() => knobSide(page)).toBe('dark');
  release();
  await domContentLoaded(page);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
});

test("the pause button doesn't push the header onto another row in Lighthouse's window", async ({ page }) => {
  // The pause button appears at the scene's first frame (src/scene/main.ts). At 412 px the header already has two rows,
  // so it only moves the navigation sideways. Shown here by hand, so the test needs no scene.
  await page.setViewportSize({ width: 412, height: 823 });
  await page.goto('/');
  const header = await box(page, '.site-header');
  await page.locator('[data-scene-pause]').evaluate((button: HTMLElement) => (button.hidden = false));
  await expect(page.locator('[data-scene-pause]')).toBeVisible();
  expect((await box(page, '.site-header')).height).toBe(header.height);
});
