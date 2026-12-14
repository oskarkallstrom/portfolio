// Helpers for the live scene's browser tests (SPEC.md, "The 3D background"). The test browser has no graphics card, so
// the tests open About with `?scene=force`, which lets the loader accept Chrome's software renderer (SwiftShader), and
// they make the browser report other devices by patching what WebGL tells the page before the page's scripts run.
import { expect, type Page } from '@playwright/test';

/** About with the scene forced on. */
export const SCENE_PAGE = '/?scene=force';
/** The scene's files: its code with three.js, the background thread, the map file and the head model (which only
 *  comes once the page is scrolled to the room). */
export const SCENE_FILE =
  /\/_astro\/scene\.[\w-]+\.js$|\/_astro\/worker-[\w-]+\.js$|\/map\/vasastan\.json$|\/_astro\/head\.[\w-]+\.glb$/;
/** The software renderer draws slowly, and slower still while other tests run beside it. */
export const FIRST_FRAME_TIMEOUT = 90_000;
/** A phone-sized window: the low setting, the quickest for the software renderer to draw. */
export const SMALL = { width: 360, height: 800 };
/** A renderer name from a real graphics card, as Chrome on Windows reports it. */
export const HARDWARE = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)';

export const sceneCanvas = (page: Page) => page.locator('canvas.scene-canvas');
export const pauseButton = (page: Page) => page.locator('[data-scene-pause]');

/** Waits until the scene has drawn its first frame with the whole city; the canvas then fades in over the still image. */
export async function waitForFirstFrame(page: Page) {
  await expect(page.locator('canvas.scene-canvas[data-shown]'), 'the scene draws its first frame').toHaveCount(1, {
    timeout: FIRST_FRAME_TIMEOUT,
  });
}

/** Every request for a scene file, as its path, in order. Chromium reports the background thread's requests (the map
 *  file) for the page too. */
export function recordSceneRequests(page: Page): string[] {
  const found: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (SCENE_FILE.test(path)) found.push(path);
  });
  return found;
}

/** Uncaught errors and rejected promises on the page: what a visitor could see as a broken page. */
export function recordPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

export interface WebglReport {
  /** WebGL 2 doesn't start at all. */
  noWebgl2?: boolean;
  /** WebGL 2 won't start when the page asks it to fail on a "major performance caveat". */
  caveat?: boolean;
  /** The renderer's name, as the WEBGL_debug_renderer_info extension reports it (RENDERER itself says "WebKit WebGL",
   *  as in Chrome). */
  renderer?: string;
}

/** Makes the browser report a device: patches WebGL before the page's own scripts run. */
export async function reportWebgl(page: Page, report: WebglReport) {
  await page.addInitScript((report: WebglReport) => {
    const canvasProto = HTMLCanvasElement.prototype as unknown as { getContext: (...args: unknown[]) => unknown };
    const getContext = canvasProto.getContext;
    canvasProto.getContext = function (this: HTMLCanvasElement, type: unknown, attributes?: unknown) {
      const caveatAsked = (attributes as { failIfMajorPerformanceCaveat?: boolean } | undefined)
        ?.failIfMajorPerformanceCaveat;
      if (type === 'webgl2' && (report.noWebgl2 || (report.caveat && caveatAsked))) return null;
      return getContext.call(this, type, attributes);
    };
    if (report.renderer !== undefined) {
      const glProto = WebGL2RenderingContext.prototype as unknown as { getParameter: (name: number) => unknown };
      const getParameter = glProto.getParameter;
      glProto.getParameter = function (this: WebGL2RenderingContext, name: number) {
        if (name === 0x1f01 /* RENDERER */) return 'WebKit WebGL';
        if (name === 0x9246 /* UNMASKED_RENDERER_WEBGL */) return report.renderer;
        return getParameter.call(this, name);
      };
    }
  }, report);
}

interface FrameLog {
  /** When each frame was drawn (performance.now()). */
  frames: number[];
  /** How many frames the browser offered (requestAnimationFrame callbacks). */
  offered: number;
}

/**
 * Logs the frames the scene draws: a frame is one task in which WebGL draws. With `draw: false` the drawing itself is
 * skipped, so that the software renderer's slowness (a few frames a second) can't hide how often the scene asks to
 * draw; the 30-frame cap test uses it. With `hz: 120` the browser offers a frame every 1/120 s, like a 120 Hz screen.
 */
export async function logFrames(page: Page, { draw = true, hz = 0 }: { draw?: boolean; hz?: number } = {}) {
  await page.addInitScript(
    ({ draw, hz }: { draw: boolean; hz: number }) => {
      const log: FrameLog = { frames: [], offered: 0 };
      (window as unknown as { __sceneFrameLog: FrameLog }).__sceneFrameLog = log;
      let inFrame = false;
      const glProto = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const name of [
        'drawArrays',
        'drawElements',
        'drawArraysInstanced',
        'drawElementsInstanced',
        'drawRangeElements',
      ]) {
        const original = glProto[name]!;
        glProto[name] = function (this: unknown, ...args: unknown[]) {
          if (!inFrame) {
            inFrame = true;
            log.frames.push(performance.now());
            setTimeout(() => (inFrame = false), 0);
          }
          return draw ? original.apply(this, args) : undefined;
        };
      }
      if (hz) {
        window.requestAnimationFrame = (callback) =>
          window.setTimeout(() => {
            log.offered++;
            callback(performance.now());
          }, 1000 / hz);
        window.cancelAnimationFrame = (id) => window.clearTimeout(id);
      } else {
        const request = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (callback) =>
          request((time) => {
            log.offered++;
            callback(time);
          });
      }
    },
    { draw, hz },
  );
}

/** The frame log so far. */
export function frameLog(page: Page): Promise<FrameLog> {
  return page.evaluate(() => {
    const log = (window as unknown as { __sceneFrameLog: FrameLog }).__sceneFrameLog;
    return { frames: [...log.frames], offered: log.offered };
  });
}

/** How many frames the scene draws in the next `ms` milliseconds. */
export async function framesDuring(page: Page, ms: number): Promise<number> {
  const before = (await frameLog(page)).frames.length;
  await page.waitForTimeout(ms);
  return (await frameLog(page)).frames.length - before;
}
