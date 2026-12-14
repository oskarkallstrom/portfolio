// AC-33: the live scene starts in day for the light theme and night for the dark theme (also with a saved choice, and
// when the switch is used before the first frame), and reaches the other mode within 2 seconds when the theme switch
// flips the theme or the device setting changes with no saved choice. Plus the edge case "the browser blocks storage".
//
// The 2-second timings run at a normal frame rate: the scene's WebGL draw calls are counted but not carried out. The
// mode only changes on a drawn frame, and the test browser's software renderer can take over a second a frame (in CI),
// which would time the renderer rather than the scene. That night frames are darker than day frames is checked with
// real drawing.
import { expect, test, type Page } from '@playwright/test';
import { SCENE_PAGE, SMALL, logFrames, recordPageErrors, sceneCanvas, waitForFirstFrame } from './scene-helpers';

test.use({ viewport: SMALL });
test.describe.configure({ timeout: 180_000 });

const LIMIT_MS = 2000;

/** Records each change of the scene's mode with the time it happened, from now on. */
async function watchMode(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.scene-canvas')!;
    const changes: { mode: string; at: number }[] = [];
    (window as unknown as { __modes: typeof changes }).__modes = changes;
    new MutationObserver(() => changes.push({ mode: canvas.dataset.mode ?? '', at: performance.now() })).observe(
      canvas,
      {
        attributes: true,
        attributeFilter: ['data-mode'],
      },
    );
  });
}

/** Waits for the scene to reach `mode`; returns how long it took from `since` (performance.now()) and the modes seen. */
async function reach(page: Page, mode: 'day' | 'night', since: number) {
  await expect(sceneCanvas(page), `the scene reaches ${mode}`).toHaveAttribute('data-mode', mode, { timeout: 15_000 });
  const changes = await page.evaluate(() => (window as unknown as { __modes: { mode: string; at: number }[] }).__modes);
  const reached = changes.find((change) => change.mode === mode && change.at >= since);
  return {
    ms: (reached?.at ?? Number.POSITIVE_INFINITY) - since,
    modes: changes.filter((change) => change.at >= since).map((change) => change.mode),
  };
}

/** The average brightness (0 to 1) of what the canvas shows, with the page's content and the still image hidden. */
async function sceneBrightness(page: Page): Promise<number> {
  const style = await page.addStyleTag({
    content:
      'html { background: rgb(128, 128, 128) !important; } body { background: transparent !important; } body > :not(canvas.scene-canvas) { visibility: hidden !important; }',
  });
  const shot = await page.screenshot();
  await style.evaluate((element) => (element as HTMLStyleElement).remove());
  return page.evaluate(
    async (url) => {
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
      const context = canvas.getContext('2d')!;
      context.drawImage(picture, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
      return sum / (data.length / 4) / 255;
    },
    `data:image/png;base64,${shot.toString('base64')}`,
  );
}

const toggle = (page: Page) => page.locator('[data-theme-toggle]');

/** Records the mode the first frame showed: the scene marks the canvas `data-shown` and sets its mode in the same
 *  task, so an observer sees both together, before any later frame could fade to another mode. */
async function recordFirstMode(page: Page) {
  await page.addInitScript(() => {
    new MutationObserver((records, observer) => {
      for (const record of records) {
        const canvas = record.target as HTMLElement;
        if (canvas.matches('canvas.scene-canvas') && canvas.hasAttribute('data-shown')) {
          (window as unknown as { __firstMode: string }).__firstMode = canvas.dataset.mode ?? '';
          observer.disconnect();
        }
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-shown'] });
  });
}
const firstMode = (page: Page) => page.evaluate(() => (window as unknown as { __firstMode?: string }).__firstMode);

test('scene follows the theme switch', async ({ browser, baseURL }) => {
  // Starts in the theme's mode: from the device setting, or from a saved choice.
  for (const start of [
    { scheme: 'light', saved: null, mode: 'day' },
    { scheme: 'dark', saved: null, mode: 'night' },
    { scheme: 'light', saved: 'dark', mode: 'night' },
    { scheme: 'dark', saved: 'light', mode: 'day' },
  ] as const) {
    const context = await browser.newContext({ baseURL, viewport: SMALL, colorScheme: start.scheme });
    const page = await context.newPage();
    if (start.saved) await page.addInitScript((value) => localStorage.setItem('theme', value), start.saved);
    await recordFirstMode(page);
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    expect(await firstMode(page), `first frame: ${start.scheme} device, saved ${start.saved ?? 'nothing'}`).toBe(
      start.mode,
    );
    await context.close();
  }

  // The switch used while the scene is still loading: the scene starts in the new theme.
  {
    const context = await browser.newContext({ baseURL, viewport: SMALL, colorScheme: 'light' });
    const page = await context.newPage();
    await recordFirstMode(page);
    await page.goto(SCENE_PAGE);
    await expect(sceneCanvas(page)).toHaveCount(1, { timeout: 30_000 });
    const clickedAt = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('[data-theme-toggle]')!.click();
      return performance.now();
    });
    await waitForFirstFrame(page);
    const firstFrameAt = await page.evaluate(() => performance.getEntriesByName('scene-first-frame')[0]!.startTime);
    expect(clickedAt, 'the switch was used before the first frame').toBeLessThan(firstFrameAt);
    expect(await firstMode(page), 'switched to dark before the first frame: the first frame is night').toBe('night');
    await context.close();
  }

  // Night frames are darker than day frames, with real drawing.
  {
    const context = await browser.newContext({ baseURL, viewport: SMALL, colorScheme: 'light' });
    const page = await context.newPage();
    await recordFirstMode(page);
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    expect(await firstMode(page)).toBe('day');
    await expect(sceneCanvas(page)).toHaveAttribute('data-mode', 'day');
    const day = await sceneBrightness(page);
    await toggle(page).click();
    await expect(sceneCanvas(page), 'the scene reaches night').toHaveAttribute('data-mode', 'night', {
      timeout: 30_000,
    });
    await page.waitForTimeout(500);
    const dark = await sceneBrightness(page);
    test
      .info()
      .annotations.push({ type: 'brightness', description: `day ${day.toFixed(3)}, night ${dark.toFixed(3)}` });
    expect(dark, `night frames (${dark.toFixed(3)}) are darker than day frames (${day.toFixed(3)})`).toBeLessThan(
      day * 0.8,
    );
    await context.close();
  }

  // The switch flips the theme while the scene runs: the other mode within 2 seconds, fading through in-between frames.
  {
    const context = await browser.newContext({ baseURL, viewport: SMALL, colorScheme: 'light' });
    const page = await context.newPage();
    await logFrames(page, { draw: false });
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    await expect(sceneCanvas(page)).toHaveAttribute('data-mode', 'day');
    await watchMode(page);

    const toNight = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('[data-theme-toggle]')!.click();
      return performance.now();
    });
    const night = await reach(page, 'night', toNight);
    test.info().annotations.push({ type: 'day to night', description: `${Math.round(night.ms)} ms` });
    expect(night.ms, `day to night took ${Math.round(night.ms)} ms`).toBeLessThanOrEqual(LIMIT_MS);
    expect(night.modes, 'it fades through in-between frames').toContain('changing');

    const toDay = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('[data-theme-toggle]')!.click();
      return performance.now();
    });
    const back = await reach(page, 'day', toDay);
    expect(back.ms, `night to day took ${Math.round(back.ms)} ms`).toBeLessThanOrEqual(LIMIT_MS);
    await context.close();
  }

  // The device setting changes, with no saved choice.
  {
    const context = await browser.newContext({ baseURL, viewport: SMALL, colorScheme: 'light' });
    const page = await context.newPage();
    await logFrames(page, { draw: false });
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    await watchMode(page);
    const before = await page.evaluate(() => performance.now());
    await page.emulateMedia({ colorScheme: 'dark' });
    const night = await reach(page, 'night', before);
    expect(night.ms, `device setting to dark: ${Math.round(night.ms)} ms`).toBeLessThanOrEqual(LIMIT_MS);
    const later = await page.evaluate(() => performance.now());
    await page.emulateMedia({ colorScheme: 'light' });
    const day = await reach(page, 'day', later);
    expect(day.ms, `device setting to light: ${Math.round(day.ms)} ms`).toBeLessThanOrEqual(LIMIT_MS);
    await context.close();
  }
});

test('scene runs when browser storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage is blocked', 'SecurityError');
      },
    });
  });
  const errors = recordPageErrors(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  await expect(sceneCanvas(page)).toHaveAttribute('data-mode', 'day');
  await toggle(page).click();
  await expect(sceneCanvas(page), 'the switch still turns the scene to night').toHaveAttribute('data-mode', 'night', {
    timeout: 15_000,
  });
  expect(errors).toEqual([]);
});
