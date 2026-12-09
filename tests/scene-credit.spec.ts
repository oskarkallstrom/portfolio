// AC-36: the map credit on every page that shows the scene or its still image (all of them), in both themes. Its
// links go to OpenStreetMap's copyright page and to the site's own copy of the map file, which must be the approved
// file byte for byte. From PR 4, About (the one page whose live scene shows the owner's head model) also credits the
// model, which Meshy licenses under CC BY 4.0, with a link to the licence.
import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { PAGES } from './helpers';

const CREDIT = 'Map data © OpenStreetMap contributors · one street is fictional · map file (ODbL)';
const HEAD_CREDIT = 'Head model created with Meshy, cut at the neck, reduced and coloured · CC BY 4.0';
const LICENCE = 'https://creativecommons.org/licenses/by/4.0/';
const MAP_SHA256 = '4a5a0c3974f48ae81ce096468a75ca56c91764436aac3d92e91db8140670fa9a';

test('credit is visible and its links work', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const { name, path } of PAGES) {
      const where = `${name}, ${scheme} theme`;
      await page.goto(path);
      const credit = page.locator('.map-credit');
      await expect(credit, `one credit on ${where}`).toHaveCount(1);
      await credit.scrollIntoViewIfNeeded();
      await expect(credit, `credit visible on ${where}`).toBeVisible();
      await expect(credit, `credit text on ${where}`).toHaveText(CREDIT);
      await expect(credit, `credit in the window on ${where}`).toBeInViewport();

      const links = credit.getByRole('link');
      await expect(links).toHaveCount(2);
      await expect(links.nth(0)).toHaveText('Map data © OpenStreetMap contributors');
      await expect(links.nth(0)).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
      await expect(links.nth(1)).toHaveText('one street is fictional · map file (ODbL)');
      await expect(links.nth(1)).toHaveAttribute('href', '/map/vasastan.json');

      // Both links are reachable with Tab from the top of the page.
      const wanted = ['https://www.openstreetmap.org/copyright', '/map/vasastan.json'];
      const reached: string[] = [];
      await page.locator('body').focus();
      for (let stop = 0; stop < 60 && reached.length < wanted.length; stop++) {
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => {
          const element = document.activeElement;
          return element?.closest('.map-credit') ? element.getAttribute('href') : null;
        });
        if (focused && !reached.includes(focused)) reached.push(focused);
      }
      expect(reached, `Tab reaches both credit links on ${where}`).toEqual(wanted);
    }
  }

  const response = await page.request.get('/map/vasastan.json');
  expect(response.status(), 'the map file answers').toBe(200);
  const body = await response.body();
  expect(() => JSON.parse(body.toString('utf8')), 'the map file is JSON').not.toThrow();
  expect(createHash('sha256').update(body).digest('hex'), 'the map file is the approved file').toBe(MAP_SHA256);
});

test('head model credit is on About only and links to its licence', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const { name, path } of PAGES) {
      const where = `${name}, ${scheme} theme`;
      await page.goto(path);
      const credit = page.locator('.head-credit');
      if (path !== '/') {
        await expect(credit, `no head model credit on ${where}`).toHaveCount(0);
        continue;
      }
      await expect(credit, `one head model credit on ${where}`).toHaveCount(1);
      await credit.scrollIntoViewIfNeeded();
      await expect(credit, `credit visible on ${where}`).toBeVisible();
      await expect(credit, `credit text on ${where}`).toHaveText(HEAD_CREDIT);
      await expect(credit, `credit in the window on ${where}`).toBeInViewport();
      const link = credit.getByRole('link');
      await expect(link).toHaveCount(1);
      await expect(link).toHaveText('CC BY 4.0');
      await expect(link).toHaveAttribute('href', LICENCE);

      // The licence link is reachable with Tab from the top of the page.
      let reached = false;
      await page.locator('body').focus();
      for (let stop = 0; stop < 60 && !reached; stop++) {
        await page.keyboard.press('Tab');
        reached = await page.evaluate(() => !!document.activeElement?.closest('.head-credit'));
      }
      expect(reached, `Tab reaches the licence link on ${where}`).toBe(true);
    }
  }
});
