// AC-37, the still image's part: in print the still image and the map credit are hidden on every page, and printing
// downloads no still image. About with the live scene forced on (its canvas and the pause button) comes in PR 3d.
import { expect, test } from '@playwright/test';
import { PAGES } from './helpers';

test('print view shows no scene', async ({ page }) => {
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
      await expect(page.locator('canvas'), `no canvas in print on ${name}`).toHaveCount(0);
    }
  }
  expect(stills, 'printing downloads no still image').toEqual([]);

  // A page opened on screen and then printed hides it too.
  await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
  await page.goto('/cv/');
  await expect(page.locator('.scene-still')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.scene-still'), 'no still image after switching to print').toBeHidden();
  await expect(page.locator('.map-credit'), 'no credit after switching to print').toBeHidden();
});
