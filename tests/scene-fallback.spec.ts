// AC-30: everyone the live scene doesn't reach keeps the still image, in the theme's version: without JavaScript, with
// reduced motion (also turned on while the scene runs), when WebGL 2 can't start, when the browser drops the WebGL
// context while the scene runs (the scene then doesn't come back during the visit), and when a scene file fails to
// download. No canvas is visible, the pause button is hidden, and no error appears on the page.
import { expect, test, type Page } from '@playwright/test';
import {
  SCENE_PAGE,
  SMALL,
  framesDuring,
  logFrames,
  pauseButton,
  recordPageErrors,
  recordSceneRequests,
  reportWebgl,
  sceneCanvas,
  waitForFirstFrame,
} from './scene-helpers';

test.use({ viewport: SMALL });
test.describe.configure({ timeout: 180_000 });

/** The still image in the version that matches the theme, and nothing of the live scene. */
async function expectStill(page: Page, mode: 'day' | 'night', label: string, errors: string[]) {
  await expect(sceneCanvas(page), `no canvas: ${label}`).toHaveCount(0);
  await expect(pauseButton(page), `no pause button: ${label}`).toBeHidden();
  await expect(page.locator('.scene-still'), `still image shown: ${label}`).toBeVisible();
  const background = await page
    .locator('.scene-still')
    .evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(background, `the ${mode} version of the still image: ${label}`).toMatch(new RegExp(`/_astro/${mode}-`));
  expect(errors, `no error on the page: ${label}`).toEqual([]);
}

test.describe('still image without JavaScript, with reduced motion and on WebGL failure', () => {
  test("without JavaScript, with reduced motion, and when WebGL 2 can't start", async ({ browser, baseURL }) => {
    // Without JavaScript, in both themes.
    for (const scheme of ['light', 'dark'] as const) {
      const context = await browser.newContext({
        baseURL,
        viewport: SMALL,
        colorScheme: scheme,
        javaScriptEnabled: false,
      });
      const page = await context.newPage();
      const errors = recordPageErrors(page);
      await page.goto(SCENE_PAGE, { waitUntil: 'load' });
      await expectStill(page, scheme === 'light' ? 'day' : 'night', `no JavaScript, ${scheme} theme`, errors);
      await context.close();
    }

    // Reduced motion from the start, even with ?scene=force.
    {
      const context = await browser.newContext({
        baseURL,
        viewport: SMALL,
        colorScheme: 'dark',
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      const errors = recordPageErrors(page);
      const requests = recordSceneRequests(page);
      await page.goto(SCENE_PAGE, { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      await expectStill(page, 'night', 'reduced motion', errors);
      expect(requests, 'reduced motion: no scene file requested').toEqual([]);
      await context.close();
    }

    // WebGL 2 can't start.
    {
      const context = await browser.newContext({ baseURL, viewport: SMALL, colorScheme: 'light' });
      const page = await context.newPage();
      await reportWebgl(page, { noWebgl2: true });
      const errors = recordPageErrors(page);
      await page.goto(SCENE_PAGE, { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      await expectStill(page, 'day', 'no WebGL 2', errors);
      await context.close();
    }
  });

  test('when reduced motion is turned on while the scene runs', async ({ page }) => {
    const errors = recordPageErrors(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    await expect(pauseButton(page)).toBeVisible();
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expectStill(page, 'night', 'reduced motion turned on', errors);
  });

  test('when the browser drops the WebGL context, for the rest of the visit', async ({ page }) => {
    await logFrames(page);
    const errors = recordPageErrors(page);
    const requests = recordSceneRequests(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    const requested = requests.length;

    // The browser takes the 3D graphics back, as it can under memory pressure; then offers them again.
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas.scene-canvas')!;
      const lose = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      (window as unknown as { __restore: () => void }).__restore = () => lose.restoreContext();
      lose.loseContext();
    });
    await expectStill(page, 'day', 'context dropped', errors);
    await page.evaluate(() => (window as unknown as { __restore: () => void }).__restore());
    expect(await framesDuring(page, 2000), 'no frames after the context was dropped and offered again').toBe(0);
    await expectStill(page, 'day', 'context offered again', errors);
    expect(requests.length, 'no scene file requested again').toBe(requested);
  });

  test('when the browser drops the WebGL context while the scene downloads', async ({ page }) => {
    // The loader makes the context at `load` and hands it over once the scene's code has arrived.
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: (...args: unknown[]) => unknown };
      const getContext = proto.getContext;
      proto.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        const context = getContext.apply(this, args);
        if (args[0] === 'webgl2' && context) (window as unknown as { __probe: unknown }).__probe = context;
        return context;
      };
    });
    const errors = recordPageErrors(page);
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let held = () => {};
    const holding = new Promise<void>((resolve) => (held = resolve));
    await page.route(/\/_astro\/scene\.[\w-]+\.js$/, async (route) => {
      held();
      await released;
      await route.continue();
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(SCENE_PAGE);
    await holding;
    await page.evaluate(() => {
      const context = (window as unknown as { __probe: WebGL2RenderingContext }).__probe;
      context.getExtension('WEBGL_lose_context')!.loseContext();
    });
    release();
    await page.waitForResponse(/\/_astro\/scene\.[\w-]+\.js$/);
    await page.waitForTimeout(2000);
    await expectStill(page, 'day', 'context dropped during the download', errors);
  });

  for (const file of [
    { label: 'the scene code', pattern: /\/_astro\/scene\.[\w-]+\.js$/ },
    { label: 'the background thread', pattern: /\/_astro\/worker-[\w-]+\.js$/ },
    { label: 'the map file', pattern: /\/map\/vasastan\.json$/ },
  ]) {
    test(`when ${file.label} fails to download`, async ({ page }) => {
      const errors = recordPageErrors(page);
      let blocked = () => {};
      const wasBlocked = new Promise<void>((resolve) => (blocked = resolve));
      await page.route(file.pattern, (route) => {
        blocked();
        return route.abort('failed');
      });
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto(SCENE_PAGE);
      await wasBlocked;
      // The scene notices the failure within a few frames and removes its canvas.
      await expect(sceneCanvas(page), 'the canvas goes').toHaveCount(0, { timeout: 30_000 });
      await page.waitForTimeout(1000);
      await expectStill(page, 'night', `${file.label} blocked`, errors);
    });
  }
});
