// AC-31: the scene's still image on every page (About shows it until the live scene comes in PR 3d): the day version
// in the light theme and the night version in the dark theme, also without JavaScript; it changes with the theme
// switch and follows a saved choice; and the browser downloads only the file on screen, in the shape that fits the window.
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './helpers';

const STILL = /\/_astro\/(day|night)-(tall|mid|wide)\.[\w-]+\.(avif|webp)$/;
const SIZES = [
  { width: 390, height: 844, shape: 'tall' },
  { width: 1024, height: 880, shape: 'mid' },
  { width: 1280, height: 800, shape: 'wide' },
] as const;

/** Every still-image file the page asks for, as "day-wide.avif". */
function recordStills(page: Page): string[] {
  const files: string[] = [];
  page.on('request', (request) => {
    const match = new URL(request.url()).pathname.match(STILL);
    if (match) files.push(`${match[1]}-${match[2]}.${match[3]}`);
  });
  return files;
}

/** The still image's file as the page shows it, and how many colours a strip at the window's left edge has: one
 *  for a plain page background, many for the image. */
async function shown(page: Page) {
  const background = await page
    .locator('.scene-still')
    .evaluate((element) => getComputedStyle(element).backgroundImage);
  const match = background.match(/\/_astro\/(day|night)-(tall|mid|wide)\./);
  const strip = await page.screenshot({ clip: { x: 0, y: 200, width: 12, height: 300 } });
  const colours = await page.evaluate(
    async (url) => {
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
      const context = canvas.getContext('2d')!;
      context.drawImage(picture, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const found = new Set<number>();
      for (let i = 0; i < data.length; i += 4) found.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
      return found.size;
    },
    `data:image/png;base64,${strip.toString('base64')}`,
  );
  return { file: match ? `${match[1]}-${match[2]}` : background, colours };
}

test('still image follows the theme and downloads once', async ({ browser, baseURL }) => {
  // 3 window sizes × 2 themes × with and without JavaScript × 4 pages.
  test.setTimeout(180_000);
  for (const size of SIZES) {
    for (const scheme of ['light', 'dark'] as const) {
      const mode = scheme === 'light' ? 'day' : 'night';
      const other = scheme === 'light' ? 'night' : 'day';
      for (const javaScript of [true, false]) {
        const context = await browser.newContext({
          baseURL,
          colorScheme: scheme,
          viewport: size,
          javaScriptEnabled: javaScript,
        });
        const page = await context.newPage();
        const files = recordStills(page);
        for (const { name, path } of PAGES) {
          const where = `${name} at ${size.width}×${size.height}, ${scheme} device${javaScript ? '' : ', no JavaScript'}`;
          files.length = 0;
          await page.goto(path, { waitUntil: 'networkidle' });
          // Chromium shows AVIF; browsers that can't get the WebP.
          expect(files, `only the ${mode} version in the ${size.shape} shape is downloaded on ${where}`).toEqual([
            `${mode}-${size.shape}.avif`,
          ]);
          const before = await shown(page);
          expect(before.file, `${where} shows the ${mode} version`).toBe(`${mode}-${size.shape}`);
          expect(before.colours, `the image is drawn on ${where}`).toBeGreaterThan(20);

          if (!javaScript) continue;
          await page.locator('[data-theme-toggle]').click();
          await page.waitForLoadState('networkidle');
          await expect
            .poll(async () => (await shown(page)).file, `${where}: the switch changes the image`)
            .toBe(`${other}-${size.shape}`);
          expect(files, `${where}: the switch downloads the other version, once`).toEqual([
            `${mode}-${size.shape}.avif`,
            `${other}-${size.shape}.avif`,
          ]);
          expect((await shown(page)).colours, `the ${other} image is drawn on ${where}`).toBeGreaterThan(20);
          // Back to the device setting for the next page.
          await page.evaluate(() => window.localStorage.clear());
        }
        await context.close();
      }
    }
  }

  // A returning visitor whose saved choice differs from the device setting gets only the chosen version.
  for (const [scheme, saved, mode] of [
    ['light', 'dark', 'night'],
    ['dark', 'light', 'day'],
  ] as const) {
    const context = await browser.newContext({ baseURL, colorScheme: scheme, viewport: { width: 1280, height: 800 } });
    await context.addInitScript((theme) => window.localStorage.setItem('theme', theme), saved);
    const page = await context.newPage();
    const files = recordStills(page);
    for (const { name, path } of PAGES) {
      const where = `${name}, ${scheme} device, ${saved} theme saved`;
      files.length = 0;
      await page.goto(path, { waitUntil: 'networkidle' });
      expect(files, `only the ${mode} version is downloaded on ${where}`).toEqual([`${mode}-wide.avif`]);
      expect((await shown(page)).file, `${where} shows the ${mode} version`).toBe(`${mode}-wide`);
    }
    await context.close();
  }
});
