// AC-25: the portrait stays hidden without a photo, and is shown optimized with one.
// The second case builds a copy of the site with a neutral test image (never a photo of the owner) that carries
// made-up metadata, and checks that the built copies carry none (AC-48).
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { checkBuiltFiles, checkFile } from '../scripts/personal-images.mjs';
import { loadProfile } from './helpers';
import { neutralPng } from './png';

/** The made-up EXIF data (with a GPS position) from the AC-48 test files, as a PNG eXIf chunk. */
function madeUpExif(): Buffer {
  const jpeg = readFileSync('tests/fixtures/personal-images/exif-gps.jpg');
  const start = jpeg.indexOf('Exif\0\0', 0, 'latin1');
  const length = jpeg.readUInt16BE(start - 2);
  return jpeg.subarray(start + 6, start - 2 + length);
}

test('portrait hidden without a photo, optimized with one', async ({ page }) => {
  test.setTimeout(180_000);

  await test.step('no portrait image: no image, no empty frame, no alt text', async () => {
    const profile = loadProfile();
    expect(profile.portrait?.image, 'profile.md ships without a portrait image').toBeFalsy();
    await page.goto('/');
    await expect(page.locator('main img, main picture, main figure, main .portrait')).toHaveCount(0);
    const alt = profile.portrait?.alt ?? '';
    if (alt) {
      expect(await page.locator('main').innerText(), 'alt text is not shown').not.toContain(alt);
      expect(await page.content(), 'alt text is nowhere in the page').not.toContain(alt);
    }
  });

  const root = mkdtempSync(join(tmpdir(), 'portrait-site-'));
  try {
    await test.step('build a copy of the site with a neutral test image', async () => {
      for (const item of ['src', 'public', 'scripts', 'astro.config.mjs', 'tsconfig.json', 'package.json']) {
        cpSync(item, join(root, item), { recursive: true });
      }
      // Link each package rather than the whole folder, so this build's caches stay out of the real node_modules.
      mkdirSync(join(root, 'node_modules'));
      for (const name of readdirSync('node_modules').filter((entry) => !entry.startsWith('.'))) {
        symlinkSync(resolve('node_modules', name), join(root, 'node_modules', name));
      }
      // The test image carries made-up EXIF, GPS and text metadata, so the build has something to strip (AC-48).
      const testImage = join(root, 'src/assets/personal/neutral-test.png');
      writeFileSync(testImage, neutralPng(1200, 1500, [
        { type: 'eXIf', data: madeUpExif() },
        { type: 'tEXt', data: Buffer.from('Comment\0Made-up test text', 'latin1') },
      ]));
      expect(checkFile(testImage), 'the source image carries metadata').toEqual([
        'neutral-test.png: carries metadata: EXIF',
        'neutral-test.png: carries metadata: GPS',
        'neutral-test.png: carries metadata: text (tEXt)',
      ]);
      const profileFile = join(root, 'src/content/profile.md');
      const source = readFileSync(profileFile, 'utf8');
      const edited = source
        .replace(/^ {2}image: .*$/m, '  image: "../assets/personal/neutral-test.png"')
        .replace(/^ {2}alt: .*$/m, '  alt: "A neutral grey-green test gradient"')
        .replace(/^ {2}caption: .*$/m, '  caption: "A neutral test caption"');
      expect(edited.match(/neutral/g), 'the portrait block was edited').toHaveLength(3);
      writeFileSync(profileFile, edited);

      const build = spawnSync('npx', ['astro', 'build', '--root', root], {
        encoding: 'utf8',
        env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      });
      expect(build.status, `build with a portrait:\n${build.stdout}\n${build.stderr}`).toBe(0);
    });

    const dist = join(root, 'dist');
    // Serve the copy's build to the browser from a made-up origin.
    const origin = 'http://portrait.localhost';
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      let file = resolve(dist, `.${decodeURIComponent(url.pathname)}`);
      if (file !== dist && !file.startsWith(dist + sep)) return route.abort();
      if (url.pathname.endsWith('/')) file = join(file, 'index.html');
      if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ path: file });
    });

    await test.step('the portrait is shown, optimized, with its alt text and caption', async () => {
      await page.goto(`${origin}/`);
      const image = page.locator('main figure img');
      await expect(image).toHaveCount(1);
      await expect(image).toBeVisible();
      await expect(image).toHaveAttribute('alt', 'A neutral grey-green test gradient');
      await expect(page.locator('main figure figcaption')).toHaveText('A neutral test caption');
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);

      const attributes = await image.evaluate((element: HTMLImageElement) => ({
        width: element.getAttribute('width'),
        height: element.getAttribute('height'),
        src: element.getAttribute('src') ?? '',
        srcset: element.getAttribute('srcset') ?? '',
        current: element.currentSrc,
      }));
      expect(Number(attributes.width), 'width is set').toBeGreaterThan(0);
      expect(Number(attributes.height), 'height is set').toBeGreaterThan(0);

      const candidates = attributes.srcset
        .split(',')
        .map((candidate) => candidate.trim().split(/\s+/)[0] ?? '')
        .filter(Boolean);
      expect(candidates.length, 'srcset offers sizes').toBeGreaterThan(0);
      const sizes = new Set([...candidates, attributes.src]);
      expect(sizes.size, 'at most three sizes').toBeLessThanOrEqual(3);

      for (const url of [...sizes, attributes.current]) {
        expect(url, `${url} is WebP or AVIF`).toMatch(/\.(webp|avif)(\?|$)/);
        const response = await page.request.get(new URL(url, `${origin}/`).href).catch(() => null);
        // page.request doesn't go through page.route, so read the file from the build instead.
        const bytes = response?.ok() ? await response.body() : readFileSync(join(dist, new URL(url, `${origin}/`).pathname));
        const isWebp = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
        const isAvif = bytes.subarray(4, 12).toString('latin1') === 'ftypavif';
        expect(isWebp || isAvif, `${url} holds WebP or AVIF data`).toBe(true);
      }
    });

    await test.step('the built copies carry no metadata', async () => {
      const built = checkBuiltFiles(dist);
      expect(built.files.length, 'images in the build').toBeGreaterThan(0);
      expect(built.problems).toEqual([]);
    });

    await test.step('the original test image is not shipped', async () => {
      const shipped = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
          entry.isDirectory() ? shipped(join(dir, entry.name)) : [join(dir, entry.name)],
        );
      expect(shipped(dist).filter((file) => /neutral-test.*\.png$/.test(file))).toEqual([]);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
