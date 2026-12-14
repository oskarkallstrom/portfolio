// AC-35's browser part: with the scene forced on, the camera is at the opening view at the top of the page and at the
// 4th-storey window when scrolled to the bottom, easing along its path in between (also on the way back up, as after
// "Back to top"). That it never enters a building on the way is checked in tests/scene-smoke.spec.ts.
//
// The camera moves a share of the way each frame, as in the design, so it needs about 90 frames to settle at the end
// of its path: 3 seconds at 30 frames a second. The test browser's software renderer can take over a second a frame
// (in CI), so here the scene's WebGL draw calls are counted but not carried out, and the scene runs at a normal frame
// rate. Where the camera is doesn't depend on drawing.
import { expect, test, type Page } from '@playwright/test';
import { SCENE_PAGE, SMALL, logFrames, sceneCanvas, waitForFirstFrame } from './scene-helpers';

test.use({ viewport: SMALL });

/** Records each change of the camera's place (data-view: opening, path or window), from now on. */
async function watchView(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.scene-canvas')!;
    const views: string[] = [];
    (window as unknown as { __views: string[] }).__views = views;
    new MutationObserver(() => views.push(canvas.dataset.view ?? '')).observe(canvas, {
      attributes: true,
      attributeFilter: ['data-view'],
    });
  });
}
const views = (page: Page) => page.evaluate(() => (window as unknown as { __views: string[] }).__views.splice(0));

test('camera follows the scroll to the window', async ({ page }) => {
  test.setTimeout(120_000);
  await logFrames(page, { draw: false });
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  await expect(sceneCanvas(page), 'at the top: the opening view').toHaveAttribute('data-view', 'opening');
  await watchView(page);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(sceneCanvas(page), 'scrolled to the bottom: at the window').toHaveAttribute('data-view', 'window', {
    timeout: 30_000,
  });
  expect(await views(page), 'it eases along the path to the window').toEqual(['path', 'window']);

  // Back to the top in one jump, as the "Back to top" link does.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(sceneCanvas(page), 'back at the top: the opening view').toHaveAttribute('data-view', 'opening', {
    timeout: 30_000,
  });
  expect(await views(page), 'it eases back along the path').toEqual(['path', 'opening']);
});
