// AC-32, AC-41 and AC-42's browser part: the pause button, no drawing while the tab is hidden or the canvas is off
// screen, and at most 30 frames a second.
import { expect, test } from '@playwright/test';
import { PAGES } from './helpers';
import { SCENE_PAGE, SMALL, frameLog, framesDuring, logFrames, pauseButton, waitForFirstFrame } from './scene-helpers';

test.use({ viewport: SMALL });
test.describe.configure({ timeout: 120_000 });

/** Long enough for several frames even on the software renderer (a few frames a second). */
const WATCH_MS = 2000;
/** Lets a frame already under way finish before counting. */
const SETTLE_MS = 400;

test('pause button stops and restarts drawing', async ({ page }) => {
  // Absent whenever the live scene doesn't run: on the other pages, and on About when the device isn't capable (this
  // machine's software renderer without ?scene=force).
  for (const { name, path } of PAGES.filter((item) => item.path !== '/')) {
    await page.goto(path);
    await expect(pauseButton(page), `no pause button on ${name}`).toHaveCount(0);
  }
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await expect(pauseButton(page), 'no pause button without the scene').toBeHidden();

  await logFrames(page);
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  const button = page.getByRole('button', { name: 'Pause background' });
  await expect(button, 'visible once the scene runs').toBeVisible();
  await expect(button).toHaveAttribute('aria-pressed', 'false');

  // Reachable with Tab, with a visible focus ring.
  let reached = false;
  for (let presses = 0; presses < 30 && !reached; presses++) {
    await page.keyboard.press('Tab');
    reached = await button.evaluate((element) => element === document.activeElement);
  }
  expect(reached, 'Tab reaches the pause button').toBe(true);
  const ring = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(ring.style, 'focus ring shown').not.toBe('none');
  expect(ring.width, 'focus ring at least 2 px wide').toBeGreaterThanOrEqual(2);

  // Pressing it (here with the keyboard) stops the drawing until it is pressed again.
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(SETTLE_MS);
  expect(await framesDuring(page, WATCH_MS), 'no frames while paused').toBe(0);
  await page.keyboard.press('Space');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(await framesDuring(page, WATCH_MS), 'frames again after the second press').toBeGreaterThan(0);

  // And with the mouse.
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(SETTLE_MS);
  expect(await framesDuring(page, WATCH_MS), 'no frames while paused by a click').toBe(0);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(await framesDuring(page, WATCH_MS), 'frames again after the second click').toBeGreaterThan(0);
});

test('no drawing while hidden or off screen', async ({ page }) => {
  // Draws are counted but not carried out: a frame the software renderer is still drawing (several seconds in CI) would
  // hold up the page's notice that the tab is hidden or the canvas moved, and the count would time the renderer.
  await logFrames(page, { draw: false });
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  expect(await framesDuring(page, WATCH_MS), 'drawing at first').toBeGreaterThan(0);

  // The tab is hidden: the browser reports it through document.visibilityState and a visibilitychange event.
  const setHidden = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (hidden ? 'hidden' : 'visible'),
      });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await page.waitForTimeout(SETTLE_MS);
  expect(await framesDuring(page, WATCH_MS), 'no frames while the tab is hidden').toBe(0);
  await setHidden(false);
  expect(await framesDuring(page, WATCH_MS), 'frames again once the tab is visible').toBeGreaterThan(0);

  // The canvas is fully off screen. It is fixed to the window, so it is moved out of it here.
  await page.locator('canvas.scene-canvas').evaluate((canvas) => (canvas.style.transform = 'translateY(-300vh)'));
  await page.waitForTimeout(SETTLE_MS);
  expect(await framesDuring(page, WATCH_MS), 'no frames while the canvas is off screen').toBe(0);
  await page.locator('canvas.scene-canvas').evaluate((canvas) => (canvas.style.transform = ''));
  expect(await framesDuring(page, WATCH_MS), 'frames again once the canvas is back').toBeGreaterThan(0);

  // Each reason holds on its own: paused with the button, the tab hidden and shown again, still paused.
  await pauseButton(page).click();
  await setHidden(true);
  await setHidden(false);
  await page.waitForTimeout(SETTLE_MS);
  expect(await framesDuring(page, WATCH_MS), 'still paused after the tab was hidden and shown').toBe(0);
  await pauseButton(page).click();
  expect(await framesDuring(page, WATCH_MS), 'frames again after the button').toBeGreaterThan(0);
});

test('frame rate is capped at 30 while the scene sets up too (120 Hz screen)', async ({ page }) => {
  // Until its first frame the scene does its setup work in every frame the browser offers, and draws only in some of
  // them. Counted here: the tasks that draw to the canvas itself (not to the scene's off-screen images, such as the
  // shadows and the light bake), from the start until a second after the first frame, each at the time of the frame it
  // was drawn in (the time the scene's frame timer goes by). As in the test below, the draw calls are counted but not
  // carried out, and the browser offers a frame every 1/120 s.
  await page.addInitScript(() => {
    const log: number[] = [];
    (window as unknown as { __canvasFrames: number[] }).__canvasFrames = log;
    const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    const toCanvas = new WeakMap<object, boolean>();
    const bind = gl.bindFramebuffer!;
    gl.bindFramebuffer = function (this: object, target: unknown, framebuffer: unknown) {
      // FRAMEBUFFER and DRAW_FRAMEBUFFER set where drawing goes; null is the canvas.
      if (target === 0x8d40 || target === 0x8ca9) toCanvas.set(this, framebuffer === null);
      return bind.call(this, target, framebuffer);
    };
    let inTask = false;
    /** The time of the animation frame being run, as the scene gets it. */
    let frameTime: number | null = null;
    for (const name of [
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced',
      'drawRangeElements',
    ]) {
      gl[name] = function (this: object) {
        if (!inTask && toCanvas.get(this) !== false) {
          inTask = true;
          log.push(frameTime ?? performance.now());
          setTimeout(() => (inTask = false), 0);
        }
        return undefined;
      };
    }
    window.requestAnimationFrame = (callback) =>
      window.setTimeout(() => {
        frameTime = performance.now();
        try {
          callback(frameTime);
        } finally {
          frameTime = null;
        }
      }, 1000 / 120);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  const firstFrame = await page.evaluate(() => performance.getEntriesByName('scene-first-frame')[0]!.startTime);
  await page.waitForFunction((until) => performance.now() > until, firstFrame + 1000);
  const frames = await page.evaluate(() => (window as unknown as { __canvasFrames: number[] }).__canvasFrames.slice());
  const before = frames.filter((at) => at < firstFrame - 1);
  expect(before.length, 'the scene draws to the canvas while it sets up').toBeGreaterThan(2);
  const gaps = frames
    .filter((at) => at <= firstFrame + 1000)
    .slice(1)
    .map((at, i) => at - frames[i]!);
  // The frame timer draws a frame only when at least 32 ms have passed since the last one (src/scene/frame-timer.ts).
  expect(
    Math.min(...gaps),
    `shortest time between frames drawn to the canvas (${frames.length} frames)`,
  ).toBeGreaterThanOrEqual(31.99);
});

for (const hz of [60, 120]) {
  // @timing: runs on its own, after the other tests (playwright.config.ts).
  test(`frame rate is capped at 30 (${hz} Hz screen)`, { tag: '@timing' }, async ({ page }) => {
    // The software renderer draws only a few frames a second, which would pass this test without the cap doing
    // anything. So here the scene's WebGL draw calls are counted but not carried out: the scene runs as fast as the
    // browser offers frames, and only the cap holds it back. At 60 Hz the browser's own frames are used; for 120 Hz
    // they are offered every 1/120 s.
    await logFrames(page, { draw: false, hz: hz === 60 ? 0 : hz });
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    await page.waitForTimeout(SETTLE_MS);
    const before = await frameLog(page);
    await page.waitForTimeout(3000);
    const after = await frameLog(page);
    const frames = after.frames.slice(before.frames.length);
    const seconds = (frames.at(-1)! - frames[0]!) / 1000;
    const drawn = (frames.length - 1) / seconds;
    const offered = (after.offered - before.offered) / 3;
    // Printed as well, so a passing run in CI shows how much room is left.
    console.log(
      `AC-42 (${hz} Hz): browser offered ${offered.toFixed(1)} frames a second, scene drew ${drawn.toFixed(2)} ` +
        `(${frames.length} frames in ${seconds.toFixed(2)} s)`,
    );
    expect(offered, `the browser offered about ${hz} frames a second`).toBeGreaterThan(hz * 0.75);
    expect(drawn, `frames drawn a second (${frames.length} frames in ${seconds.toFixed(2)} s)`).toBeLessThanOrEqual(
      30.5,
    );
    expect(drawn, 'the scene still draws at about 30 a second').toBeGreaterThan(25);
  });
}
