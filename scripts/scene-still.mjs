// Renders the scene's still images (`npm run scene:still`): the engine's first frame with the whole city, which is
// the live scene's opening view, in each mode (day, night) and shape (see src/lib/scene-still.ts). Run it by hand
// after a change to the scene, then `npm run scene:colours` (AC-38). Neither the build nor CI runs it.
//
// It serves the engine from src/scene/ with Vite (which Astro brings), runs it in headless Chromium on the software
// renderer at each shape's size, and saves the canvas as WebP in src/assets/scene/, without touching anything else.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  SOURCE_QUALITY,
  STILL_DATE,
  STILL_FRAMINGS,
  STILL_MODES,
  STILL_SEASON,
  stillFile,
} from '../src/lib/scene-still.ts';

const repo = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(repo, 'src', 'assets', 'scene');

// A page with nothing but the canvas, so the scroll position is the top: the opening view.
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>still</title>
<style>html, body { margin: 0; overflow: hidden; } canvas { position: fixed; inset: 0; width: 100vw; height: 100vh; }</style>
</head><body><canvas></canvas><script type="module" src="/main.js"></script></body></html>`;

// Starts the engine as About will, and keeps the first frame with the whole city. The canvas is read in the same
// task the frame was drawn in, so the browser hasn't cleared it yet.
const MAIN = `import { startScene } from '@scene/engine.ts';
const q = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas');
const scene = startScene({
  canvas,
  mapUrl: '/map/vasastan.json',
  detail: 'full',
  light: q.get('light') === '1',
  date: new Date(q.get('date')),
  onFirstFrame() {
    window.__still = { url: canvas.toDataURL('image/webp', Number(q.get('quality'))), width: canvas.width, height: canvas.height };
    setTimeout(() => scene.stop());
  },
  onError(error) { window.__still = { error: String(error) }; },
});`;

const work = mkdtempSync(join(tmpdir(), 'scene-still-'));
writeFileSync(join(work, 'index.html'), PAGE);
writeFileSync(join(work, 'main.js'), MAIN);

const server = await createServer({
  root: work,
  publicDir: join(repo, 'public'),
  logLevel: 'error',
  resolve: { alias: { '@scene': join(repo, 'src', 'scene') } },
  server: { host: '127.0.0.1', port: 0, fs: { allow: [work, repo] } },
});
let browser;
try {
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('no address for the page server');
  // The browser tests' flag: some Chrome versions refuse software WebGL without it (SPEC: "The 3D background").
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader'],
  });
  console.log(`Rendering the still images (${STILL_SEASON}, ${STILL_DATE}) into src/assets/scene/`);
  for (const mode of STILL_MODES) {
    for (const framing of STILL_FRAMINGS) {
      const context = await browser.newContext({
        viewport: { width: framing.width, height: framing.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const query = new URLSearchParams({
        light: mode.light ? '1' : '0',
        date: STILL_DATE,
        quality: String(SOURCE_QUALITY),
      });
      await page.goto(`http://127.0.0.1:${address.port}/?${query}`);
      await page.waitForFunction(() => '__still' in window, null, { timeout: 300_000 });
      const still = await page.evaluate(() => /** @type {any} */ (window).__still);
      await context.close();
      if (still.error || errors.length)
        throw new Error(`${mode.name} ${framing.name}: ${still.error ?? errors.join('; ')}`);
      // The engine draws at the window's size when the pixel budget allows; a different size would be another view.
      if (still.width !== framing.width || still.height !== framing.height) {
        throw new Error(
          `${mode.name} ${framing.name}: drew ${still.width}×${still.height}, expected ${framing.width}×${framing.height}`,
        );
      }
      if (!still.url.startsWith('data:image/webp;base64,'))
        throw new Error(`${mode.name} ${framing.name}: the browser didn't write WebP`);
      const bytes = Buffer.from(still.url.slice(still.url.indexOf(',') + 1), 'base64');
      const file = stillFile(mode.name, framing.name);
      writeFileSync(join(outDir, file), bytes);
      const sha = createHash('sha256').update(bytes).digest('hex');
      console.log(
        `  ${file}  ${framing.width}×${framing.height}  ${(bytes.length / 1024).toFixed(0)} KB  SHA-256 ${sha}`,
      );
    }
  }
} finally {
  await browser?.close();
  await server.close();
  rmSync(work, { recursive: true, force: true });
}
