// The scene lowers its pixel ratio on its own when its frames come too slowly (SPEC.md, "Detail settings"). The design's
// rule waited for frames over 50 ms apart on average (under 20 a second), so a scene stuck at 20–25 frames a second,
// as on the owner's laptop, never lowered it. A plain lower limit would catch healthy screens too: at 50, 75 or 100 Hz
// the frame timer draws every 40 ms. So the scene compares its frames with what the screen allows.
//
// The unit tests feed the rule (src/scene/frame-pace.ts) and the real frame timer the times a browser would offer
// frames at. The browser test gives the scene its frames at set times: the draw calls are counted but not carried out, and the
// browser's frames come from a timer, with the time each frame reports set by the test, so the machine's own speed
// doesn't decide.
import { expect, test } from '@playwright/test';
import { createPaceWatch, expectedGap, PACE_WINDOW, SLOW_FACTOR } from '../src/scene/frame-pace';
import { createFrameTimer } from '../src/scene/frame-timer';
import { SCENE_PAGE, SMALL, sceneCanvas, waitForFirstFrame } from './scene-helpers';

test.use({ viewport: SMALL, deviceScaleFactor: 1 });
test.describe.configure({ timeout: 120_000 });

/** A browser on a screen that refreshes `hz` times a second, each refresh up to `wobble` ms early or late. Once the
 *  scene draws, it offers its next frame on the first refresh at least `cost` ms later: the time the graphics card
 *  takes over the frame (0: it keeps up). Runs for `seconds`, with `setup` seconds of frames before the first frame,
 *  and returns how many of the rule's decisions found the frames too slow, of how many. */
function simulate({ hz, wobble = 0, cost = 0, seconds = 20, setup = 1, slips = 0 }: { hz: number; wobble?: number; cost?: number; seconds?: number; setup?: number; slips?: number }) {
  const timer = createFrameTimer();
  const pace = createPaceWatch();
  const period = 1000 / hz;
  let slow = 0, decisions = 0, drawn = 0, busyUntil = 0;
  for (let i = 0; i < hz * (seconds + setup); i++) {
    const now = i * period + Math.sin(i * 12.9898) * wobble;
    if (now < busyUntil) continue;
    pace.offered(now);
    if (!timer.due(now) || i < hz * setup) continue;
    drawn++;
    // Every `slips`-th frame takes the graphics card one refresh longer than usual.
    const extra = slips && drawn % slips === 0 ? period : 0;
    busyUntil = now + cost + extra - 0.5;
    if (pace.drawn(now)) slow++;
    if (drawn > 1 && (drawn - 1) % PACE_WINDOW === 0) decisions++;
  }
  return { slow, decisions };
}

test.describe('frame pace rule (fake clock)', () => {
  test('frames from a screen that keeps up never count as too slow', () => {
    for (const hz of [50, 59.94, 60, 75, 90, 100, 120, 144, 165, 240]) {
      for (const wobble of [0, 0.5, 1]) {
        const { slow, decisions } = simulate({ hz, wobble });
        expect(decisions, `${hz} Hz`).toBeGreaterThan(5);
        expect(slow, `${hz} Hz, refreshes up to ${wobble} ms early or late`).toBe(0);
      }
    }
  });

  test('a browser that offers 30 frames a second never counts as too slow', () => {
    // Some browsers do in a power-saving mode, while the scene draws or not.
    expect(simulate({ hz: 30 }).slow).toBe(0);
    expect(simulate({ hz: 30, wobble: 1 }).slow).toBe(0);
  });

  test('a frame that now and then takes a refresh longer does not count as too slow', () => {
    for (const hz of [60, 75, 120, 144]) expect(simulate({ hz, slips: 8 }).slow, `${hz} Hz, one in 8 late`).toBe(0);
  });

  test('frames at 20 to 25 a second count as too slow', () => {
    // On screens where the frame timer draws 30 a second.
    for (const hz of [60, 90, 120, 144, 165, 240]) {
      for (const fps of [20, 22, 25]) {
        const { slow, decisions } = simulate({ hz, cost: 1000 / fps, wobble: 0.5 });
        expect(slow, `${hz} Hz with a graphics card that takes ${(1000 / fps).toFixed(1)} ms a frame`).toBe(decisions);
      }
    }
    // At 50, 75 and 100 Hz the frame timer draws every 40 ms: 25 a second is the most these screens give the scene, so
    // a smaller drawing would gain nothing there. Slower than that counts.
    for (const hz of [50, 75, 100]) {
      for (const fps of [20, 22]) {
        const { slow, decisions } = simulate({ hz, cost: 1000 / fps, wobble: 0.5 });
        expect(slow, `${hz} Hz with a graphics card that takes ${(1000 / fps).toFixed(1)} ms a frame`).toBe(decisions);
      }
      expect(simulate({ hz, cost: 40, wobble: 0.5 }).slow, `${hz} Hz at 25 a second`).toBe(0);
    }
  });

  test('frames that are slow from the start count as too slow', () => {
    // A browser that never offers frames faster than 22 a second, even during setup.
    const pace = createPaceWatch();
    let slow = 0;
    for (let i = 0; i < 400; i++) {
      pace.offered(i * 45);
      if (pace.drawn(i * 45)) slow++;
    }
    expect(slow).toBeGreaterThan(5);
  });

  test('a pause and frames spent on setup do not count', () => {
    const pace = createPaceWatch();
    let now = 0;
    for (let i = 0; i < 60; i++) pace.offered((now += 1000 / 60));
    let slow = 0;
    for (let i = 1; i <= 10 * PACE_WINDOW; i++) {
      // A frame drawn every 33.3 ms, but every fifth one comes after 400 ms of pause or a run of setup frames.
      now += i % 5 === 0 ? 400 : 1000 / 30;
      if (i % 5 === 0) pace.skip();
      pace.offered(now);
      if (pace.drawn(now)) slow++;
    }
    expect(slow).toBe(0);
  });

  test('the gap the frame timer keeps, by screen', () => {
    const cases: [number, number][] = [[60, 1000 / 30], [120, 1000 / 30], [240, 1000 / 30], [50, 40], [75, 40], [100, 40], [144, 5000 / 144], [30, 1000 / 30], [22, 1000 / 30]];
    for (const [hz, gap] of cases) expect(expectedGap(1000 / hz), `${hz} Hz`).toBeCloseTo(gap, 6);
    expect(SLOW_FACTOR * expectedGap(1000 / 60), 'too slow at 60 Hz: over this many ms on average').toBeCloseTo(38.33, 1);
  });
});

/** Drawn frames the scene averages over before it decides. */
const WINDOW = PACE_WINDOW;

for (const item of [
  { label: 'a 75 Hz screen that keeps up', before: 1000 / 75, after: 1000 / 75, lowers: false },
  { label: 'a browser that offers 30 frames a second (as in a power-saving mode)', before: 1000 / 30, after: 1000 / 30, lowers: false },
  { label: 'a 60 Hz screen whose frames come every 45 ms once the scene draws (22 a second)', before: 1000 / 60, after: 45, lowers: true },
]) {
  test(`pixel ratio ${item.lowers ? 'drops' : 'stays'} on ${item.label}`, async ({ page }) => {
    await page.addInitScript(({ before, after }) => {
      const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) gl[name] = () => undefined;
      const state = { offeredAfterFirstFrame: 0 };
      (window as unknown as { __pace: typeof state }).__pace = state;
      // One timer stands in for the screen: each tick is a refresh, and every callback asked for before it runs in it
      // with the same time, as in a browser (Playwright's own waiting asks for frames too).
      let time = performance.now();
      let waiting = new Map<number, FrameRequestCallback>();
      let id = 0;
      let ticking = false;
      const tick = () => {
        ticking = false;
        const shown = performance.getEntriesByName('scene-first-frame').length > 0;
        time += shown ? after : before;
        if (shown) state.offeredAfterFirstFrame++;
        const run = waiting;
        waiting = new Map();
        for (const callback of run.values()) {
          try {
            callback(time);
          } catch (error) {
            setTimeout(() => { throw error; });
          }
        }
        schedule();
      };
      const schedule = () => {
        if (ticking || !waiting.size) return;
        ticking = true;
        window.setTimeout(tick, 8);
      };
      window.requestAnimationFrame = (callback) => {
        waiting.set(++id, callback);
        schedule();
        return id;
      };
      window.cancelAnimationFrame = (handle) => void waiting.delete(handle);
    }, item);
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    const full = await sceneCanvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.width);
    expect(full, 'the drawing starts at the window width (pixel ratio 1)').toBe(SMALL.width);
    // Four of the scene's decisions: four windows of drawn frames, at one drawn frame per this many offered.
    const perDrawn = Math.ceil(32 / item.after);
    await page.waitForFunction((count) => (window as unknown as { __pace: { offeredAfterFirstFrame: number } }).__pace.offeredAfterFirstFrame >= count, 4 * WINDOW * perDrawn + 10, { timeout: 60_000, polling: 100 });
    const width = await sceneCanvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.width);
    if (item.lowers) expect(width, 'the drawing is smaller: the pixel ratio dropped').toBeLessThan(full);
    else expect(width, 'the drawing keeps its size').toBe(full);
  });
}
