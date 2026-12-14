// AC-12, plus the edge cases "a very long name, job title or company name" and "the visitor resizes the window or
// turns the phone" (the canvas follows).
//
// The scene's WebGL draw calls are counted but not carried out here: what is checked is the page's layout and the
// canvas's size, not what is drawn. The test browser's software renderer can take several seconds a frame (in CI), and
// the page can't respond to a resize until the frame is done.
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './helpers';
import { SCENE_PAGE, logFrames, waitForFirstFrame } from './scene-helpers';

async function hasHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

/** The canvas fills the new window, and its drawing has been resized to the window's shape. */
async function expectCanvasFits(page: Page, label: string) {
  // The scene resizes its drawing on the window's resize event, which can come a moment after the new layout.
  await expect
    .poll(
      () =>
        page
          .locator('canvas.scene-canvas')
          .evaluate((canvas: HTMLCanvasElement) =>
            Math.abs(canvas.width / canvas.height - canvas.clientWidth / canvas.clientHeight),
          ),
      {
        message: `the drawing has the canvas's shape: ${label}`,
      },
    )
    .toBeLessThan(0.02);
  const fit = await page.locator('canvas.scene-canvas').evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    window: { width: window.innerWidth, height: window.innerHeight },
    drawing: canvas.width / canvas.height,
  }));
  expect(fit.width, `canvas as wide as the window: ${label}`).toBe(fit.window.width);
  // As tall as the window with a phone's toolbars hidden (100lvh), so at least as tall as the window.
  expect(fit.height, `canvas at least as tall as the window: ${label}`).toBeGreaterThanOrEqual(fit.window.height);
  expect(Math.abs(fit.drawing - fit.width / fit.height), `the drawing has the canvas's shape: ${label}`).toBeLessThan(
    0.02,
  );
}

test('no horizontal scroll at 360 and 1280 px, also after resizing with the scene running', async ({ page }) => {
  test.setTimeout(240_000);
  await logFrames(page, { draw: false });
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const { name, path } of PAGES) {
      await page.goto(path);
      expect(await hasHorizontalScroll(page), `${name} at ${width} px`).toBe(false);
    }
    // About with the scene forced on and running.
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    expect(await hasHorizontalScroll(page), `About with the scene at ${width} px`).toBe(false);
    await expectCanvasFits(page, `${width} px`);
  }

  // The window resized from 1280 to 360 px while the scene runs (the loop above ends at 1280 px).
  await page.setViewportSize({ width: 360, height: 800 });
  await expect
    .poll(() => page.locator('canvas.scene-canvas').evaluate((canvas: HTMLCanvasElement) => canvas.clientWidth))
    .toBe(360);
  expect(await hasHorizontalScroll(page), 'About after resizing to 360 px').toBe(false);
  await expectCanvasFits(page, 'resized from 1280 to 360 px');

  // A phone turned from portrait to landscape while the scene runs.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  await expectCanvasFits(page, 'phone in portrait');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect
    .poll(() => page.locator('canvas.scene-canvas').evaluate((canvas: HTMLCanvasElement) => canvas.clientWidth))
    .toBe(844);
  expect(await hasHorizontalScroll(page), 'About after turning the phone').toBe(false);
  await expectCanvasFits(page, 'phone turned to landscape');
  await expect(page.locator('canvas.scene-canvas[data-shown]'), 'the scene keeps running').toHaveCount(1);
});

test('long names and titles wrap without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const long = 'Verylongunbrokenwordwithoutanyspaces'.repeat(4);
  for (const { name, path } of PAGES) {
    await page.goto(path);
    await page.evaluate((text) => {
      const selector = [
        '.site-name, h1, h2, .role, .headline, h3, .entry-head p, .plain-list li, .cv-contact a, .site-footer p',
        '.summary, .key-skills li, .company, .pill, .contact-email, .contact-other a, .chips li, .languages dt, .languages dd',
      ].join(', ');
      document.querySelectorAll(selector).forEach((element) => {
        element.textContent = text;
      });
    }, long);
    expect(await hasHorizontalScroll(page), `${name} with long text`).toBe(false);
  }
});
