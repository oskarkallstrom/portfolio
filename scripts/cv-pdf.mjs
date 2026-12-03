// Builds cv.pdf from the built CV page after every `astro build`, so the PDF can't drift from the page.
// If anything goes wrong (no CV page, no browser), the build fails and no PDF is left behind.
import { chromium } from '@playwright/test';
import { access, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Requests to this made-up origin are answered from the build folder; everything else is blocked.
const ORIGIN = 'http://cv.localhost';

/**
 * @param {string} distDir The build output folder.
 * @param {{ executablePath?: string }} [options] Browser binary; defaults to CHROME_PATH, else Playwright's own Chromium.
 */
export async function buildCvPdf(distDir, { executablePath = process.env.CHROME_PATH || undefined } = {}) {
  const root = resolve(distDir);
  const pdfPath = join(root, 'cv.pdf');
  await rm(pdfPath, { force: true });
  await access(join(root, 'cv', 'index.html'));

  const browser = await chromium.launch({ executablePath });
  try {
    // No JavaScript: the PDF is the plain CV page in the light theme, with no analytics.
    const context = await browser.newContext({ colorScheme: 'light', javaScriptEnabled: false });
    const page = await context.newPage();
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN) return route.abort();
      let file = resolve(root, `.${decodeURIComponent(url.pathname)}`);
      if (file !== root && !file.startsWith(root + sep)) return route.abort();
      if (url.pathname.endsWith('/')) file = join(file, 'index.html');
      try {
        await access(file);
      } catch {
        return route.fulfill({ status: 404, body: '' });
      }
      return route.fulfill({ path: file });
    });

    const response = await page.goto(`${ORIGIN}/cv/`, { waitUntil: 'load' });
    if (!response?.ok()) throw new Error(`CV page answered ${response?.status() ?? 'nothing'}`);
    await page.emulateMedia({ media: 'print', colorScheme: 'light' });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
    await writeFile(pdfPath, pdf);
  } finally {
    await browser.close();
  }
  return pdfPath;
}

/** Astro integration: run buildCvPdf when a build finishes. */
export function cvPdf() {
  return {
    name: 'cv-pdf',
    hooks: {
      /** @param {{ dir: URL, logger: { info(message: string): void } }} options */
      'astro:build:done': async ({ dir, logger }) => {
        const pdfPath = await buildCvPdf(fileURLToPath(dir));
        logger.info(`Wrote ${pdfPath}`);
      },
    },
  };
}
