// AC-25: the portrait stays hidden without a photo, and is shown optimized with one, placed by the window's width.
// The second case builds a copy of the site with a neutral test image (never a photo of the owner) that carries
// made-up metadata, and checks that the built copies carry none (AC-48).
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { checkBuiltFiles, checkFile } from '../scripts/personal-images.mjs';
import { neutralPng } from './png';

/** The made-up EXIF data (with a GPS position) from the AC-48 test files, as a PNG eXIf chunk. */
function madeUpExif(): Buffer {
  const jpeg = readFileSync('tests/fixtures/personal-images/exif-gps.jpg');
  const start = jpeg.indexOf('Exif\0\0', 0, 'latin1');
  const length = jpeg.readUInt16BE(start - 2);
  return jpeg.subarray(start + 6, start - 2 + length);
}

test('portrait hidden without a photo, optimized with one', async ({ page }) => {
  test.setTimeout(240_000);

  const root = mkdtempSync(join(tmpdir(), 'portrait-site-'));
  try {
    for (const item of ['src', 'public', 'scripts', 'astro.config.mjs', 'tsconfig.json', 'package.json']) {
      cpSync(item, join(root, item), { recursive: true });
    }
    // Link each package rather than the whole folder, so this build's caches stay out of the real node_modules.
    mkdirSync(join(root, 'node_modules'));
    for (const name of readdirSync('node_modules').filter((entry) => !entry.startsWith('.'))) {
      symlinkSync(resolve('node_modules', name), join(root, 'node_modules', name));
    }
    const profileFile = join(root, 'src/content/profile.md');
    const original = readFileSync(profileFile, 'utf8');

    /**
     * Builds the copy with `portrait` as the profile's portrait block (replacing the real one, if any). Expects the
     * build to pass, or, given `failure`, to fail with that message.
     */
    const buildWith = (portrait: string[], failure?: string) => {
      const lines = original.split('\n');
      const close = lines.indexOf('---', 1);
      const at = lines.findIndex((line, index) => index > 0 && index < close && line.startsWith('portrait:'));
      let end = at + 1;
      while (at !== -1 && end < close && /^\s/.test(lines[end] ?? '')) end += 1;
      if (at === -1) lines.splice(close, 0, ...portrait);
      else lines.splice(at, end - at, ...portrait);
      writeFileSync(profileFile, lines.join('\n'));
      const build = spawnSync('npx', ['astro', 'build', '--root', root], {
        encoding: 'utf8',
        env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      });
      const output = `${build.stdout}\n${build.stderr}`;
      if (failure) {
        expect(build.status, `build with ${portrait.join(' ')} fails`).not.toBe(0);
        expect(output).toContain(failure);
      } else {
        expect(build.status, `build with ${portrait.join(' ')}:\n${output}`).toBe(0);
      }
    };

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

    await test.step('no portrait image: no image, no empty frame, no alt text', async () => {
      buildWith(['portrait:', '  image: ""', '  alt: "A neutral hidden alt text"', '  caption: "A neutral hidden caption"']);
      await page.goto(`${origin}/`);
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.locator('main img, main picture, main figure, main .portrait')).toHaveCount(0);
      const html = await page.content();
      expect(html, 'alt text is nowhere in the page').not.toContain('A neutral hidden alt text');
      expect(html, 'caption is nowhere in the page').not.toContain('A neutral hidden caption');
    });

    // The test image carries made-up EXIF, GPS and text metadata, so the build has something to strip (AC-48).
    const testImage = join(root, 'src/assets/personal/neutral-test.png');
    writeFileSync(testImage, neutralPng(1200, 1500, [
      { type: 'eXIf', data: madeUpExif() },
      { type: 'tEXt', data: Buffer.from('Comment\0Made-up test text', 'latin1') },
    ]));
    expect(checkFile(testImage, { portrait: true }), 'the source image carries metadata').toEqual([
      'neutral-test.png: carries metadata: EXIF',
      'neutral-test.png: carries metadata: GPS',
      'neutral-test.png: carries metadata: text (tEXt)',
    ]);
    const image = page.locator('main figure img');

    await test.step('with Astro\'s own image helper, a bad portrait fails the build and names the field', async () => {
      copyFileSync(testImage, join(root, 'src/assets/elsewhere.png'));
      buildWith(
        ['portrait:', '  image: "../assets/elsewhere.png"', '  alt: "A neutral grey-green test gradient"'],
        'portrait.image must be a file in src/assets/personal/',
      );
      buildWith(['portrait:', '  image: "../assets/personal/neutral-test.png"', '  alt: ""'], 'portrait.alt is required when portrait.image is set');
    });

    await test.step('a portrait without a caption has no caption element', async () => {
      buildWith(['portrait:', '  image: "../assets/personal/neutral-test.png"', '  alt: "A neutral grey-green test gradient"', '  caption: ""']);
      await page.goto(`${origin}/`);
      await expect(image).toHaveCount(1);
      await expect(image).toHaveAttribute('alt', 'A neutral grey-green test gradient');
      await expect(page.locator('main figure figcaption')).toHaveCount(0);
    });

    buildWith([
      'portrait:',
      '  image: "../assets/personal/neutral-test.png"',
      '  alt: "A neutral grey-green test gradient"',
      '  caption: "A neutral test caption"',
    ]);

    await test.step('the portrait is shown, optimized, with its alt text and caption', async () => {
      await page.goto(`${origin}/`);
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

    /** The About grid's cards and the portrait's photo, as laid out in the current window. */
    const aboutLayout = () =>
      page.evaluate(() => {
        const box = (element: Element) => {
          const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
          return { left, top, right, bottom, width, height };
        };
        const grid = document.querySelector('.grid--about') as HTMLElement;
        const bio = grid.firstElementChild as HTMLElement;
        const figure = grid.querySelector('figure.portrait') as HTMLElement;
        const skills = grid.querySelector('.key-skills-card') as HTMLElement;
        const img = figure.querySelector('img') as HTMLImageElement;
        const caption = figure.querySelector('figcaption');
        const inside = getComputedStyle(figure);
        // Where each card's first lines start, measured from the card's top. A card stretched taller than its text
        // keeps these the same only if its text stays at the top.
        const offsets = (card: HTMLElement, selectors: string[]) =>
          selectors.map((selector) => Math.round(card.querySelector(selector)!.getBoundingClientRect().top - card.getBoundingClientRect().top));
        return {
          grid: box(grid),
          bio: box(bio),
          figure: box(figure),
          skills: box(skills),
          img: box(img),
          caption: caption ? box(caption) : null,
          padding: {
            left: parseFloat(inside.paddingLeft),
            right: parseFloat(inside.paddingRight),
            top: parseFloat(inside.paddingTop),
            bottom: parseFloat(inside.paddingBottom),
            gap: parseFloat(inside.rowGap),
          },
          // The photo's own shape, from the width and height the build sets (it may not have loaded yet below the fold).
          shape: Number(img.getAttribute('height')) / Number(img.getAttribute('width')),
          fit: getComputedStyle(img).objectFit,
          text: { bio: offsets(bio, ['h2', '.bio p']), skills: offsets(skills, ['h3', 'li']) },
        };
      });
    const near = (actual: number, expected: number, what: string) =>
      expect(Math.abs(actual - expected), `${what}: ${actual} against ${expected}`).toBeLessThanOrEqual(1);
    const keepsShape = (layout: Awaited<ReturnType<typeof aboutLayout>>) =>
      expect(Math.abs(layout.img.height / layout.img.width / layout.shape - 1), 'the photo keeps its own shape').toBeLessThan(0.01);
    let wide: Awaited<ReturnType<typeof aboutLayout>> | undefined;

    await test.step('the portrait sits beside the bio and the key skills, its photo never stretched', async () => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${origin}/`);
      wide = await aboutLayout();
      // Wide: the bio with the key skills under it, and the portrait to their right, as tall as both together.
      expect(wide.figure.left, 'portrait right of the bio').toBeGreaterThan(wide.bio.right);
      near(wide.skills.left, wide.bio.left, 'key skills under the bio');
      expect(wide.skills.top, 'key skills under the bio').toBeGreaterThan(wide.bio.bottom);
      near(wide.figure.top, wide.bio.top, 'portrait top at the bio top');
      near(wide.figure.bottom, wide.skills.bottom, 'portrait bottom at the key skills bottom');
      // The photo fills the card inside its padding, above the caption: cropped to fit, not stretched.
      near(wide.img.left, wide.figure.left + wide.padding.left, 'photo left');
      near(wide.img.right, wide.figure.right - wide.padding.right, 'photo right');
      near(wide.img.top, wide.figure.top + wide.padding.top, 'photo top');
      const below = wide.caption ? wide.caption.top - wide.padding.gap : wide.figure.bottom - wide.padding.bottom;
      near(wide.img.bottom, below, 'photo bottom');
      expect(wide.fit, 'the photo is cropped to fill, not stretched').toBe('cover');

      // Middle: the bio across the full width, then the portrait beside the key skills.
      await page.setViewportSize({ width: 700, height: 900 });
      await page.goto(`${origin}/`);
      const middle = await aboutLayout();
      near(middle.bio.width, middle.grid.width, 'bio across the full width');
      expect(middle.figure.top, 'portrait under the bio').toBeGreaterThan(middle.bio.bottom);
      near(middle.skills.top, middle.figure.top, 'key skills beside the portrait');
      expect(middle.skills.left, 'key skills right of the portrait').toBeGreaterThan(middle.figure.right);
      keepsShape(middle);

      // Phone: one column, with the bio, the portrait and the key skills in that order.
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`${origin}/`);
      const phone = await aboutLayout();
      near(phone.figure.left, phone.bio.left, 'portrait in the bio column');
      near(phone.figure.width, phone.bio.width, 'portrait as wide as the bio');
      expect(phone.figure.top, 'portrait under the bio').toBeGreaterThan(phone.bio.bottom);
      expect(phone.skills.top, 'key skills under the portrait').toBeGreaterThan(phone.figure.bottom);
      keepsShape(phone);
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

    await test.step('the bio and the key skills keep to the top of their cards when the portrait is taller', async () => {
      writeFileSync(join(root, 'src/assets/personal/neutral-tall.png'), neutralPng(600, 1500));
      buildWith(['portrait:', '  image: "../assets/personal/neutral-tall.png"', '  alt: "A tall neutral grey-green test gradient"']);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${origin}/`);
      const tall = await aboutLayout();
      expect(tall.bio.height, 'the bio card is stretched beside the tall portrait').toBeGreaterThan(wide!.bio.height + 50);
      expect(tall.skills.height, 'the key skills card is stretched too').toBeGreaterThan(wide!.skills.height + 50);
      expect(tall.text, 'the text starts where it does in cards that fit it').toEqual(wide!.text);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
