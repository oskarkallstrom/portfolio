// Measures the colours text can sit on over the scene's still image (AC-38), for tests/scene-contrast.spec.ts:
// `npm run scene:colours` after `npm run build`. In each theme's mode (day for light, night for dark) and at each
// window size, it shows the built page with only the still image and a full-window layer blurred like the glass,
// takes a screenshot, and keeps every distinct colour, rounded to 32 levels per channel. Since the image is fixed
// while the page scrolls, any part of it can end up behind any glass. The live scene's colours come in PR 3d.
//
// Each colour is stored as the darker corner of its cell, 8 levels wide per channel ("#08f010" covers 8–15, 240–247,
// 16–23). The test checks each text against both corners and keeps the worse, so every colour is rounded toward the
// worse contrast for that text. A fingerprint of everything the colours depend on makes the test fail when any of it
// changes without measuring again.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
export const FIXTURE = 'tests/fixtures/scene-colours.json';

/** The window sizes measured: a phone (the tall image), a nearly square window (the middle one) and a laptop (the
 *  wide one). AC-38 names 360 and 1280 px wide; 1024 covers the third shape. */
export const STILL_SIZES = [
  { width: 360, height: 800 },
  { width: 1024, height: 880 },
  { width: 1280, height: 800 },
];
export const THEMES = /** @type {const} */ (['light', 'dark']);
export const sizeKey = (/** @type {{ width: number, height: number }} */ size) => `${size.width}x${size.height}`;

const sha256 = (/** @type {Buffer | string} */ bytes) => createHash('sha256').update(bytes).digest('hex');

/** The glass blur, from global.css (`--blur`). */
export function glassBlur() {
  const css = readFileSync(join(repo, 'src/styles/global.css'), 'utf8');
  const blur = css.match(/--blur:\s*([^;]+);/)?.[1]?.trim();
  if (!blur) throw new Error('no --blur in src/styles/global.css');
  return blur;
}

/** What the still image's colours depend on: the source images, their settings and the code that shows them (which
 *  file, how it's cropped), the versions of Astro and sharp that encode the served files, and the glass blur. */
export function stillFingerprint() {
  const css = readFileSync(join(repo, 'src/styles/global.css'), 'utf8');
  const rule = css.match(/\n\.scene-still \{[^}]*\}/)?.[0];
  if (!rule) throw new Error('no .scene-still rule in src/styles/global.css');
  const files = [
    'src/lib/scene-still.ts',
    'src/components/SceneStill.astro',
    ...readdirSync(join(repo, 'src/assets/scene')).sort().map((name) => `src/assets/scene/${name}`),
  ];
  const version = (/** @type {string} */ name) => JSON.parse(readFileSync(join(repo, 'node_modules', name, 'package.json'), 'utf8')).version;
  return {
    files: Object.fromEntries(files.map((file) => [file, sha256(readFileSync(join(repo, file)))])),
    stillRule: sha256(rule),
    encoder: { astro: version('astro'), sharp: version('sharp') },
    blur: glassBlur(),
  };
}

// Requests to this made-up origin are answered from the build folder; everything else is blocked.
const ORIGIN = 'http://colours.localhost';

/**
 * Measures the still image's colours from the built site in `distDir`.
 * @param {string} distDir
 * @returns {Promise<Record<string, Record<string, string[]>>>} theme → window size → colours
 */
export async function measureStill(distDir, { executablePath = process.env.CHROME_PATH || undefined } = {}) {
  const root = resolve(distDir);
  await access(join(root, 'privacy', 'index.html'));
  const browser = await chromium.launch({ executablePath });
  /** @type {Record<string, Record<string, string[]>>} */
  const colours = {};
  try {
    for (const theme of THEMES) {
      colours[theme] = {};
      for (const size of STILL_SIZES) {
        const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, colorScheme: theme });
        const page = await context.newPage();
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== ORIGIN) return route.abort();
          let file = resolve(root, `.${decodeURIComponent(url.pathname)}`);
          if (file !== root && !file.startsWith(root + sep)) return route.abort();
          if (url.pathname.endsWith('/')) file = join(file, 'index.html');
          try {
            return route.fulfill({ body: await readFile(file), contentType: contentType(file) });
          } catch {
            return route.fulfill({ status: 404, body: '' });
          }
        });
        const image = page.waitForResponse((response) => /\/_astro\/[^/]+\.(avif|webp)$/.test(response.url()) && response.ok());
        await page.goto(`${ORIGIN}/privacy/`, { waitUntil: 'load' });
        const file = (await image).url().split('/').pop();
        // Only the still image, under a layer blurred like the glass (the same `--blur` the glass uses).
        await page.addStyleTag({
          content: `body > :not(.scene-still, #measure) { visibility: hidden !important; }
            #measure { position: fixed; inset: 0; backdrop-filter: var(--blur); -webkit-backdrop-filter: var(--blur); }`,
        });
        const layer = await page.evaluate(() => {
          const measure = Object.assign(document.createElement('div'), { id: 'measure' });
          document.body.append(measure);
          const style = getComputedStyle(measure);
          return { visibility: style.visibility, filter: style.backdropFilter, blur: getComputedStyle(document.body).getPropertyValue('--blur').trim() };
        });
        if (layer.visibility !== 'visible' || layer.filter !== layer.blur) throw new Error(`the blur layer isn't working: ${JSON.stringify(layer)}`);
        await page.waitForTimeout(500);
        const shot = await page.screenshot({ type: 'png' });
        const cells = await page.evaluate(async (dataUrl) => {
          const picture = new Image();
          picture.src = dataUrl;
          await picture.decode();
          const canvas = document.createElement('canvas');
          canvas.width = picture.width;
          canvas.height = picture.height;
          const context2d = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
          context2d.drawImage(picture, 0, 0);
          const { data } = context2d.getImageData(0, 0, canvas.width, canvas.height);
          const found = new Set();
          for (let i = 0; i < data.length; i += 4) found.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3));
          return [...found].sort((a, b) => a - b);
        }, `data:image/png;base64,${shot.toString('base64')}`);
        await context.close();
        // A page background with no image would give a handful of colours; the image gives hundreds.
        if (cells.length < 20) throw new Error(`${theme} ${sizeKey(size)}: only ${cells.length} colours; did the still image (${file}) load?`);
        colours[theme][sizeKey(size)] = cells.map((cell) => '#' + [cell >> 10, (cell >> 5) & 31, cell & 31].map((level) => (level * 8).toString(16).padStart(2, '0')).join(''));
        console.log(`  ${theme} ${sizeKey(size)}: ${cells.length} colours from ${file}`);
      }
    }
  } finally {
    await browser.close();
  }
  return colours;
}

function contentType(/** @type {string} */ file) {
  const types = { '.html': 'text/html', '.avif': 'image/avif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json' };
  return Object.entries(types).find(([extension]) => file.endsWith(extension))?.[1] ?? 'application/octet-stream';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log('Measuring the still image\'s colours from dist/ (run `npm run build` first)');
  const colours = await measureStill(join(repo, 'dist'));
  const fixture = {
    about:
      'AC-38: every distinct colour of the still image, blurred like the glass, by theme and window size. Each is the darker corner of its cell, 8 levels wide per channel; the test takes the worse of both corners. Made by `npm run scene:colours`; the fingerprint names what the colours depend on.',
    still: { fingerprint: stillFingerprint(), colours },
  };
  // One line per list of colours, so a new measurement shows as a short diff.
  const text = JSON.stringify(fixture, (_key, value) => (Array.isArray(value) ? `@@${JSON.stringify(value)}` : value), 2).replace(/"@@(\[.*?\])"/g, (_, list) => list.replace(/\\"/g, '"'));
  writeFileSync(join(repo, FIXTURE), text + '\n');
  console.log(`Wrote ${FIXTURE}`);
}
