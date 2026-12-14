// AC-13: no layout shift from the theme switch while a page loads. The switch used to be hidden in the HTML and shown
// at DOMContentLoaded. Chrome sometimes draws the page before it has read all of the HTML: it draws the part it has
// (the header) and reads on. Then the switch appeared after the first paint, the header grew, wrapped onto a second row
// at 388–455 px wide and pushed the page down 48 px: a layout shift of 0.27 in Lighthouse's mobile run (412 × 823) on
// the owner's laptop, which cost 13 points of its performance score, seen in 1 of 6 runs on the live site.
//
// The tests make both cases happen every time, with a script of their own that the test holds until it lets it go:
// - "parse": a parser-blocking script right after the header, so the page is drawn while the browser still reads the
//   HTML (the case on the live site). Only the CSS can show the switch then.
// - "DOMContentLoaded": a deferred script at the end of the body, as any script loaded with `defer` would be,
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
  page.waitForFunction(
    () => (window as unknown as { __loadState: { domContentLoaded: boolean } }).__loadState.domContentLoaded,
  );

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
    test(`theme switch is in place from the first paint (${scheme} device, ${mode} held)`, async ({
      browser,
      baseURL,
    }) => {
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
          if (mode === 'parse')
            expect(held.readyState, `${label}: the browser is still reading the HTML`).toBe('loading');
          else expect(held.domContentLoaded, `${label}: DOMContentLoaded is held back`).toBe(false);

          const toggle = page.locator('[data-theme-toggle]');
          expect.soft(await toggle.isVisible(), `${label}: the switch shows`).toBe(true);
          expect.soft(await knobSide(page), `${label}: the knob shows the ${scheme} theme`).toBe(scheme);
          if (mode === 'DOMContentLoaded') {
            // The page is parsed: the switch's state for screen readers is set without waiting for DOMContentLoaded.
            await expect
              .soft(toggle, `${label}: aria-pressed is set once the page is parsed`)
              .toHaveAttribute('aria-pressed', String(scheme === 'dark'));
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
  for (const [scheme, saved] of [
    ['light', 'dark'],
    ['dark', 'light'],
  ] as const) {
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
  // and the button's space is held (see the next test), so it adds no row. Shown here by hand, so the test needs no
  // scene.
  await page.setViewportSize({ width: 412, height: 823 });
  await page.goto('/');
  const header = await box(page, '.site-header');
  await page.locator('[data-scene-pause]').evaluate((button: HTMLElement) => (button.hidden = false));
  await expect(page.locator('[data-scene-pause]')).toBeVisible();
  expect((await box(page, '.site-header')).height).toBe(header.height);
});

// The pause button sits right of the theme switch, and its space is held from the first paint (decided 2026-12-10).
// Left of the switch, it pushed the switch right on phones, where the header has two rows (the switch moved 48 px);
// right of it with no space held, it would push the switch and the links left on wider screens, where the header is one
// row aligned to its right edge. Shown here by hand, so the test needs no scene.
test('nothing in the header moves when the pause button appears', async ({ page }) => {
  for (const width of [360, 412, 430, 480, 768, 1280]) {
    await page.setViewportSize({ width, height: 823 });
    await page.goto('/');
    const parts = ['.site-header', '.nav-list', '[data-theme-toggle]'];
    // Before the scene starts: hidden, with its space held.
    await expect(page.locator('[data-scene-pause]'), `${width} px: hidden until the scene starts`).toBeHidden();
    const held = await box(page, '[data-scene-pause]');
    expect(held.width, `${width} px: its space is held`).toBeGreaterThan(40);
    const before = await Promise.all(parts.map((part) => box(page, part)));
    await page.locator('[data-scene-pause]').evaluate((button: HTMLElement) => (button.hidden = false));
    await expect(page.locator('[data-scene-pause]')).toBeVisible();
    const after = await Promise.all(parts.map((part) => box(page, part)));
    parts.forEach((part, i) => expect.soft(after[i], `${width} px: ${part} doesn't move`).toEqual(before[i]));
    const toggle = await box(page, '[data-theme-toggle]');
    const pause = await box(page, '[data-scene-pause]');
    expect.soft(pause, `${width} px: the pause button shows in the space held for it`).toEqual(held);
    expect
      .soft(pause.x, `${width} px: the pause button is right of the theme switch`)
      .toBeGreaterThan(toggle.x + toggle.width - 1);
    expect.soft(pause.y, `${width} px: on the same row`).toBe(toggle.y + (toggle.height - pause.height) / 2);
  }
});

test('the held space is out of reach for the keyboard, screen readers and the mouse', async ({ page }) => {
  // AC-32: while the scene doesn't run, the pause button can't be reached, though its space is held.
  await page.goto('/');
  await expect(page.locator('[data-scene-pause]')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Pause background' }), 'not in the accessibility tree').toHaveCount(0);
  expect(await page.locator('header').ariaSnapshot(), 'not in the accessibility tree').not.toContain(
    'Pause background',
  );
  let passedSwitch = false;
  for (let presses = 0; presses < 12; presses++) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      return { pause: !!element?.closest('[data-scene-pause]'), toggle: !!element?.closest('[data-theme-toggle]') };
    });
    expect(focused.pause, 'Tab never lands on the hidden pause button').toBe(false);
    passedSwitch ||= focused.toggle;
  }
  expect(passedSwitch, 'Tab went past the theme switch, where the pause button would come next').toBe(true);
  const space = await box(page, '[data-scene-pause]');
  const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-scene-pause]'), {
    x: space.x + space.width / 2,
    y: space.y + space.height / 2,
  });
  expect(hit, 'a click on the space reaches no button').toBe(false);
  // Shown, it is found by the same checks.
  await page.locator('[data-scene-pause]').evaluate((button: HTMLElement) => (button.hidden = false));
  await expect(page.getByRole('button', { name: 'Pause background' })).toHaveCount(1);
});

test('no space is held for the pause button where the scene never starts', async ({ browser, baseURL }) => {
  // With reduced motion, a request to save data or JavaScript off there is no scene (SceneLoader.astro), so the theme
  // switch ends the header, as on the CV page.
  const saveData = () => Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
  for (const [name, options, init] of [
    ['reduced motion', { reducedMotion: 'reduce' as const }, null],
    ['save data', {}, saveData],
    ['JavaScript off', { javaScriptEnabled: false }, null],
  ] as const) {
    const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 823 }, ...options });
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    await page.goto('/');
    const space = await page.locator('[data-scene-pause]').evaluate((button) => button.getBoundingClientRect().width);
    expect.soft(space, `no space held: ${name}`).toBe(0);
    await context.close();
  }
});

test('nothing in the header moves when reduced motion changes during a visit', async ({ browser, baseURL }) => {
  // Whether the space is held is decided once, as the page loads, as the scene's start is (SceneLoader.astro). Turned on
  // during a visit, reduced motion stops the scene and hides its button (src/scene/main.ts), and the space stays, as
  // when the scene stops for good another way. Turned off, it starts no scene, so no space appears.
  for (const [atLoad, later] of [
    ['no-preference', 'reduce'],
    ['reduce', 'no-preference'],
  ] as const) {
    for (const width of [480, 1280]) {
      const context = await browser.newContext({ baseURL, viewport: { width, height: 823 }, reducedMotion: atLoad });
      const page = await context.newPage();
      await page.goto('/');
      const parts = ['.site-header', '.nav-list', '[data-theme-toggle]'];
      const before = await Promise.all(parts.map((part) => box(page, part)));
      await page.emulateMedia({ reducedMotion: later });
      const after = await Promise.all(parts.map((part) => box(page, part)));
      parts.forEach((part, i) =>
        expect.soft(after[i], `${width} px, ${atLoad} then ${later}: ${part} doesn't move`).toEqual(before[i]),
      );
      await context.close();
    }
  }
});
