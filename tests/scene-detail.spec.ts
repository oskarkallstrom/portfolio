// AC-40's browser part: a device that meets the low-setting rule (a viewport under 768 px wide, a touch screen as the
// main pointer, or under 4 GB memory or 4 processor cores where the browser reports them) gets the low setting, and
// any other the full setting; each stays within its pixel ratio (SPEC.md, "Detail settings"). The test sets memory
// and cores itself, so the machine it runs on doesn't decide.
import { devices, expect, test, type Browser, type BrowserContextOptions } from '@playwright/test';
import { SCENE_PAGE, sceneCanvas, waitForFirstFrame } from './scene-helpers';

test.describe.configure({ timeout: 300_000 });

const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };

interface Hints {
  memory?: number;
  cores?: number;
}

async function open(browser: Browser, baseURL: string | undefined, options: BrowserContextOptions, hints: Hints) {
  const context = await browser.newContext({ ...options, baseURL });
  const page = await context.newPage();
  await page.addInitScript((hints: Hints) => {
    // undefined: the browser doesn't report it (Safari and Firefox don't report memory).
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => hints.memory });
    Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { configurable: true, get: () => hints.cores });
  }, hints);
  await page.goto(SCENE_PAGE);
  await expect(sceneCanvas(page)).toHaveCount(1, { timeout: 30_000 });
  return { context, page };
}

/** Screen pixels drawn per CSS pixel. */
const pixelRatio = (canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth;

test('phones get the low setting', async ({ browser, baseURL }) => {
  // A phone: narrow and touch, at a high pixel ratio. Low setting, pixel ratio at most 1.25.
  {
    const { context, page } = await open(browser, baseURL, devices['Pixel 7'], { memory: 8, cores: 8 });
    await expect(sceneCanvas(page), 'a phone').toHaveAttribute('data-detail', 'low');
    await waitForFirstFrame(page);
    expect(await sceneCanvas(page).evaluate(pixelRatio), 'low setting: pixel ratio at most 1.25').toBeLessThanOrEqual(
      1.25,
    );
    await context.close();
  }

  // A desktop with a fine pointer, 8 GB and 8 cores, at a pixel ratio of 2: full setting, pixel ratio at most 1.75.
  {
    const { context, page } = await open(
      browser,
      baseURL,
      { ...DESKTOP, deviceScaleFactor: 2 },
      { memory: 8, cores: 8 },
    );
    await expect(sceneCanvas(page), 'a desktop').toHaveAttribute('data-detail', 'full');
    await waitForFirstFrame(page);
    const ratio = await sceneCanvas(page).evaluate(pixelRatio);
    expect(ratio, 'full setting: pixel ratio at most 1.75').toBeLessThanOrEqual(1.75);
    expect(ratio, 'full setting: sharper than the low setting allows').toBeGreaterThan(1.25);
    await context.close();
  }

  // Each part of the rule on its own, on an otherwise full-setting desktop.
  for (const item of [
    {
      label: '767 px wide',
      options: { ...DESKTOP, viewport: { width: 767, height: 900 } },
      hints: { memory: 8, cores: 8 },
      detail: 'low',
    },
    {
      label: '768 px wide',
      options: { ...DESKTOP, viewport: { width: 768, height: 900 } },
      hints: { memory: 8, cores: 8 },
      detail: 'full',
    },
    {
      label: 'a touch screen as the main pointer',
      options: { ...DESKTOP, hasTouch: true, isMobile: true },
      hints: { memory: 8, cores: 8 },
      detail: 'low',
    },
    { label: '2 GB memory', options: DESKTOP, hints: { memory: 2, cores: 8 }, detail: 'low' },
    { label: '4 GB memory', options: DESKTOP, hints: { memory: 4, cores: 8 }, detail: 'full' },
    { label: '2 cores', options: DESKTOP, hints: { memory: 8, cores: 2 }, detail: 'low' },
    { label: 'memory and cores not reported', options: DESKTOP, hints: {}, detail: 'full' },
  ] as const) {
    const { context, page } = await open(browser, baseURL, item.options, item.hints);
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    if (item.label.startsWith('a touch')) expect(coarse, 'the browser reports a coarse main pointer').toBe(true);
    await expect(sceneCanvas(page), item.label).toHaveAttribute('data-detail', item.detail);
    await context.close();
  }
});
