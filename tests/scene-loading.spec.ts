// AC-29: the scene's files (and the head model) are requested only after the page's `load` event, and only on a capable
// device. The test makes the browser report each case (SPEC.md, "The 3D background") rather than relying on the
// machine it runs on.
import { expect, test, type Browser } from '@playwright/test';
import {
  HARDWARE,
  SCENE_PAGE,
  SMALL,
  pauseButton,
  recordPageErrors,
  recordSceneRequests,
  reportWebgl,
  sceneCanvas,
  waitForFirstFrame,
  type WebglReport,
} from './scene-helpers';

const STILL = /\/_astro\/(day|night)-(tall|mid|wide)\.[\w-]+\.(avif|webp)$/;

interface Case {
  label: string;
  path: string;
  report?: WebglReport;
  reducedMotion?: boolean;
  saveData?: boolean;
}

/** Not capable, so no scene file is requested at all. */
const NOT_CAPABLE: Case[] = [
  { label: "this machine's own software renderer", path: '/' },
  { label: 'a major performance caveat', path: '/', report: { caveat: true, renderer: HARDWARE } },
  {
    label: 'SwiftShader by name',
    path: '/',
    report: {
      renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    },
  },
  { label: 'llvmpipe by name', path: '/', report: { renderer: 'llvmpipe (LLVM 15.0.7, 256 bits)' } },
  {
    label: 'Microsoft Basic Render Driver by name',
    path: '/',
    report: {
      renderer: 'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    },
  },
  { label: 'no WebGL 2', path: '/', report: { noWebgl2: true, renderer: HARDWARE } },
  // `?scene=force` skips only the software-renderer check.
  { label: 'reduced motion, with ?scene=force', path: SCENE_PAGE, reducedMotion: true },
  { label: 'Save-Data, with ?scene=force', path: SCENE_PAGE, saveData: true },
  { label: 'no WebGL 2, with ?scene=force', path: SCENE_PAGE, report: { noWebgl2: true } },
];

/** Capable, or forced on: the scene's files are requested. */
const LOADS: Case[] = [
  { label: 'a hardware renderer with no caveat, without ?scene=force', path: '/', report: { renderer: HARDWARE } },
  { label: 'a performance caveat, with ?scene=force', path: SCENE_PAGE, report: { caveat: true } },
];

async function open(browser: Browser, baseURL: string | undefined, item: Case) {
  const context = await browser.newContext({
    baseURL,
    viewport: SMALL,
    reducedMotion: item.reducedMotion ? 'reduce' : 'no-preference',
  });
  const page = await context.newPage();
  if (item.report) await reportWebgl(page, item.report);
  if (item.saveData) {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true }) });
    });
  }
  const requests = recordSceneRequests(page);
  const errors = recordPageErrors(page);
  await page.goto(item.path, { waitUntil: 'load' });
  return { context, page, requests, errors };
}

/** The scene's three files, once each request has been made. */
async function expectSceneFiles(requests: string[], label: string) {
  await expect
    .poll(
      () => new Set(requests.map((path) => path.replace(/\/_astro\/(scene|worker)[.-][\w-]+\.js$/, '/_astro/$1.js'))),
      { message: `scene files requested: ${label}`, timeout: 30_000 },
    )
    .toEqual(new Set(['/_astro/scene.js', '/_astro/worker.js', '/map/vasastan.json']));
}

test.describe.configure({ timeout: 180_000 });

test('scene loads after the load event, only on capable devices', async ({ browser, baseURL }) => {
  // Capable (forced on): the still image's file is held back, which holds back the `load` event. Until it is let
  // through, no scene file may be requested.
  {
    const context = await browser.newContext({ baseURL, viewport: SMALL });
    const page = await context.newPage();
    const requests = recordSceneRequests(page);
    const errors = recordPageErrors(page);
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let held = () => {};
    const holding = new Promise<void>((resolve) => (held = resolve));
    await page.route(STILL, async (route) => {
      held();
      await released;
      await route.continue();
    });
    await page.goto(SCENE_PAGE, { waitUntil: 'domcontentloaded' });
    await holding;
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => document.readyState), 'the held still image holds back the load event').not.toBe(
      'complete',
    );
    expect(requests, 'no scene file before the load event').toEqual([]);

    release();
    await page.waitForLoadState('load');
    await expectSceneFiles(requests, 'forced on, after the load event');
    // The live scene replaces the still image once its first frame is drawn: the canvas fades in over it.
    await waitForFirstFrame(page);
    await expect(sceneCanvas(page), 'the canvas covers the still image').toHaveCSS('opacity', '1');
    const box = await sceneCanvas(page).boundingBox();
    expect(box, 'the canvas fills the window').toMatchObject({ x: 0, y: 0, width: SMALL.width });
    expect(errors).toEqual([]);
    await context.close();
  }

  for (const item of NOT_CAPABLE) {
    const { context, page, requests, errors } = await open(browser, baseURL, item);
    // The loader decides in a task of its own right after `load`; a scene file would be requested at once. Scrolled to
    // the end, where a running scene would ask for the head model too.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(1500);
    expect(requests, `no scene file requested: ${item.label}`).toEqual([]);
    await expect(sceneCanvas(page), `no canvas: ${item.label}`).toHaveCount(0);
    await expect(pauseButton(page), `no pause button: ${item.label}`).toBeHidden();
    await expect(page.locator('.scene-still'), `still image shown: ${item.label}`).toBeVisible();
    expect(errors, `no error: ${item.label}`).toEqual([]);
    await context.close();
  }

  for (const item of LOADS) {
    const { context, requests, errors } = await open(browser, baseURL, item);
    await expectSceneFiles(requests, item.label);
    expect(errors, `no error: ${item.label}`).toEqual([]);
    await context.close();
  }
});

test('the hardware case draws the scene without ?scene=force', async ({ page }) => {
  // The capability rule's happy path, end to end: a device that reports a graphics card gets the live scene.
  await page.setViewportSize(SMALL);
  await reportWebgl(page, { renderer: HARDWARE });
  await page.goto('/');
  await waitForFirstFrame(page);
  await expect(pauseButton(page)).toBeVisible();
});
