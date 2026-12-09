// AC-37: in print the canvas, the still image, the map credit, the head model's credit (About only, from PR 4) and the
// pause button are hidden on every page, also on About with the live scene forced on, and printing downloads no still
// image.
import { expect, test } from '@playwright/test';
import { PAGES } from './helpers';
import { SCENE_PAGE, waitForFirstFrame } from './scene-helpers';

test('print view shows no scene', async ({ page }) => {
  test.setTimeout(120_000);
  const stills: string[] = [];
  page.on('request', (request) => {
    if (/\/_astro\/(day|night)-/.test(request.url())) stills.push(request.url());
  });
  await page.emulateMedia({ media: 'print' });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ media: 'print', colorScheme: scheme });
    for (const { name, path } of PAGES) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.locator('h1'), `${name} prints its content`).toBeVisible();
      await expect(page.locator('.scene-still'), `no still image in print on ${name}`).toBeHidden();
      await expect(page.locator('.map-credit'), `no map credit in print on ${name}`).toBeHidden();
      await expect(page.locator('.head-credit'), `no head model credit in print on ${name}`).toBeHidden();
      await expect(page.locator('canvas'), `no canvas in print on ${name}`).toHaveCount(0);
      await expect(page.locator('[data-scene-pause]'), `no pause button in print on ${name}`).toBeHidden();
    }
    // About with the scene forced on, opened in print: the scene may start, but nothing of it is shown.
    await page.goto(SCENE_PAGE, { waitUntil: 'networkidle' });
    await expect(page.locator('.scene-still'), 'no still image in print on About with the scene').toBeHidden();
    await expect(page.locator('.map-credit'), 'no map credit in print on About with the scene').toBeHidden();
    await expect(page.locator('.head-credit'), 'no head model credit in print on About with the scene').toBeHidden();
    await expect(page.locator('canvas'), 'no canvas shown in print on About with the scene').toBeHidden();
    await expect(page.locator('[data-scene-pause]'), 'no pause button in print on About with the scene').toBeHidden();
  }
  expect(stills, 'printing downloads no still image').toEqual([]);

  // A page opened on screen and then printed hides it too.
  await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
  await page.goto('/cv/');
  await expect(page.locator('.scene-still')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.scene-still'), 'no still image after switching to print').toBeHidden();
  await expect(page.locator('.map-credit'), 'no credit after switching to print').toBeHidden();

  // About with the live scene running on screen, then printed: the canvas and the pause button go too.
  await page.emulateMedia({ media: 'screen' });
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  await expect(page.locator('canvas.scene-canvas')).toBeVisible();
  await expect(page.locator('[data-scene-pause]')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('canvas.scene-canvas'), 'no canvas after switching to print').toBeHidden();
  await expect(page.locator('[data-scene-pause]'), 'no pause button after switching to print').toBeHidden();
  await expect(page.locator('.scene-still'), 'no still image after switching to print, on About').toBeHidden();
  await expect(page.locator('.map-credit'), 'no credit after switching to print, on About').toBeHidden();
  await expect(page.locator('.head-credit'), 'no head model credit after switching to print, on About').toBeHidden();
});
