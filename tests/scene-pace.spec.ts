// The scene lowers its pixel ratio on its own when its frames come too slowly (SPEC.md, "Detail settings"). The design's
// rule waited for frames over 50 ms apart on average (under 20 a second), so a scene stuck at 20–25 frames a second,
// as on the owner's laptop, never lowered it. A plain lower limit would catch healthy screens too: at 50, 75 or 100 Hz
// the frame timer draws every 40 ms. So the scene compares its frames with what the screen allows.
//
// The unit tests feed the rule (src/scene/frame-pace.ts) and the real frame timer the times a browser would offer
// frames at. The browser tests give the scene its frames at set times: the draw calls are counted but not carried out,
// and the browser's frames come from a timer, with the time each frame reports set by the test, so the machine's own
// speed doesn't decide.
import { expect, test } from '@playwright/test';
import { createPaceWatch, expectedGap, PACE_WINDOW, slowLimit } from '../src/scene/frame-pace';
import { createFrameTimer } from '../src/scene/frame-timer';
import { SCENE_PAGE, SMALL, sceneCanvas, waitForFirstFrame } from './scene-helpers';

test.use({ viewport: SMALL, deviceScaleFactor: 1 });
test.describe.configure({ timeout: 120_000 });

interface Screen {
  /** Refreshes a second. */
  hz: number;
  /** How long the scene runs on this screen. */
  seconds: number;
}

/** A browser on one screen or more in turn (a window moved to another screen), each refresh up to `wobble` ms early or
 *  late. After each frame the scene draws, the browser offers its next frame on the first refresh at least `cost` ms
 *  later: the time the graphics card takes over the frame (0: it keeps up). Every `slips`-th frame drawn, the
 *  graphics card misses the refresh the frame timer would draw on next, so that frame comes one refresh late. The
 *  first second is setup, before the first frame. With `shrink`, the scene lowers its pixel ratio as the engine does
 *  when the frames are too slow, and the graphics card's time falls with the pixels drawn. Returns how many of the
 *  rule's decisions found the frames too slow, of how many, whether one did in the last 3 seconds, how many times the
 *  pixel ratio dropped, and the average gap between drawn frames. */
function simulate(screens: Screen[], { wobble = 0, cost = 0, slips = 0, shrink = false }: { wobble?: number; cost?: number; slips?: number; shrink?: boolean } = {}) {
  const timer = createFrameTimer();
  const pace = createPaceWatch();
  let slow = 0, decisions = 0, drawn = 0, busyUntil = 0, start = 0, i = 0, first = Number.NaN, last = 0;
  let quality = 1, drops = 0, slowAt = Number.NEGATIVE_INFINITY;
  for (const { hz, seconds } of screens) {
    const period = 1000 / hz;
    for (let k = 0; k < hz * seconds; k++, i++) {
      const now = start + k * period + Math.sin(i * 12.9898) * wobble;
      if (now < busyUntil) continue;
      pace.offered(now);
      if (!timer.due(now) || now < 1000) continue;
      drawn++;
      if (drawn === 1) first = now;
      last = now;
      const slip = slips > 0 && drawn % slips === 0;
      busyUntil = now + (slip ? expectedGap(period) + 1 : cost * quality * quality) - 0.5;
      const late = pace.drawn(now);
      if (late) {
        slow++;
        slowAt = now;
      }
      if (drawn > 1 && (drawn - 1) % PACE_WINDOW === 0) decisions++;
      if (late && shrink && quality > 0.5) {
        quality -= 0.15;
        drops++;
        pace.skip();
      }
    }
    start += seconds * 1000;
  }
  return { slow, decisions, lastSlow: slowAt > start - 3000, drops, average: (last - first) / (drawn - 1) };
}

const SCREENS = [50, 59.94, 60, 75, 90, 100, 120, 144, 165, 240];

test.describe('frame pace rule (fake clock)', () => {
  test('frames from a screen that keeps up never count as too slow', () => {
    for (const hz of SCREENS) {
      for (const wobble of [0, 0.5, 1]) {
        const { slow, decisions } = simulate([{ hz, seconds: 21 }], { wobble });
        expect(decisions, `${hz} Hz`).toBeGreaterThan(5);
        expect(slow, `${hz} Hz, refreshes up to ${wobble} ms early or late`).toBe(0);
      }
    }
  });

  test('a browser that offers 30 frames a second never counts as too slow', () => {
    // Some browsers do in a power-saving mode, while the scene draws or not.
    expect(simulate([{ hz: 30, seconds: 21 }]).slow).toBe(0);
    expect(simulate([{ hz: 30, seconds: 21 }], { wobble: 1 }).slow).toBe(0);
  });

  test('one frame in four a refresh late does not count as too slow', () => {
    for (const hz of [50, 60, 75, 100, 120, 144]) {
      const { slow, average } = simulate([{ hz, seconds: 21 }], { slips: 4 });
      expect(average, `${hz} Hz: the late frames make the average longer`).toBeGreaterThan(expectedGap(1000 / hz) + 1);
      expect(slow, `${hz} Hz, one frame in 4 a refresh late`).toBe(0);
    }
    // One in two is over the line at 60 Hz: 41.7 ms on average, 24 a second.
    const { slow, decisions } = simulate([{ hz: 60, seconds: 21 }], { slips: 2 });
    expect(slow).toBe(decisions);
  });

  test('frames at 20 to 25 a second count as too slow', () => {
    // On screens where the frame timer draws 30 a second.
    for (const hz of [60, 90, 120, 144, 165, 240]) {
      for (const fps of [20, 22, 25]) {
        const { slow, decisions } = simulate([{ hz, seconds: 21 }], { cost: 1000 / fps, wobble: 0.5 });
        expect(slow, `${hz} Hz with a graphics card that takes ${(1000 / fps).toFixed(1)} ms a frame`).toBe(decisions);
      }
    }
    // At 50, 75 and 100 Hz the frame timer draws every 40 ms: 25 a second is the most these screens give the scene.
    // Slower than that counts.
    for (const hz of [50, 75, 100]) {
      for (const fps of [20, 22]) {
        const { slow, decisions } = simulate([{ hz, seconds: 21 }], { cost: 1000 / fps, wobble: 0.5 });
        expect(slow, `${hz} Hz with a graphics card that takes ${(1000 / fps).toFixed(1)} ms a frame`).toBe(decisions);
      }
    }
  });

  test('the drawing gets smaller until the frames keep up, and no further', () => {
    // 22 a second at 60 Hz: one step (0.72 of the pixels) brings the graphics card under 33.3 ms.
    const one = simulate([{ hz: 60, seconds: 30 }], { cost: 45, shrink: true });
    expect(one.drops, '22 a second at 60 Hz').toBe(1);
    expect(one.lastSlow).toBe(false);
    // 10 a second: three steps (0.55 of the screen's ratio, 0.3 of the pixels).
    expect(simulate([{ hz: 60, seconds: 30 }], { cost: 100, shrink: true }).drops, '10 a second at 60 Hz').toBe(3);
    // 3 a second: down to the smallest (0.4 of the screen's ratio), and no further, though still too slow.
    const floor = simulate([{ hz: 60, seconds: 60 }], { cost: 300, shrink: true });
    expect(floor.drops, '3 a second at 60 Hz').toBe(4);
    expect(floor.lastSlow).toBe(true);
    // A screen that keeps up: none.
    for (const hz of SCREENS) expect(simulate([{ hz, seconds: 30 }], { shrink: true, wobble: 0.5 }).drops, `${hz} Hz`).toBe(0);
    // The known limit: at 50, 75 and 100 Hz a graphics card that takes just under the 40 ms the frame timer keeps there
    // leaves the browser no frame to offer in between, so the scene can't tell the screen's refresh and counts it as
    // 30 a second. The drawing gets smaller until the card has time to spare and the refresh shows again: at most two
    // steps.
    for (const hz of [50, 75, 100]) {
      const limit = simulate([{ hz, seconds: 30 }], { cost: 39, shrink: true, wobble: 0.5 });
      expect(limit.drops, `${hz} Hz at 25 a second`).toBeLessThanOrEqual(2);
      expect(limit.lastSlow, `${hz} Hz at 25 a second`).toBe(false);
    }
  });

  test('frames that are slow from the start count as too slow', () => {
    // A browser that never offers frames faster than 22 a second, even during setup; and one on a 144 Hz screen that
    // never offers more than every fourth refresh (36 a second), so the scene draws every eighth: 18 a second.
    for (const gap of [45, 4000 / 144]) {
      const pace = createPaceWatch();
      const timer = createFrameTimer();
      let slow = 0;
      for (let i = 0; i < 2000; i++) {
        pace.offered(i * gap);
        if (timer.due(i * gap) && pace.drawn(i * gap)) slow++;
      }
      expect(slow, `offered every ${gap.toFixed(1)} ms`).toBeGreaterThan(5);
    }
  });

  test('a window moved to a screen with another refresh is not too slow there', () => {
    // From a laptop's 60, 120 or 144 Hz screen to a 50, 75 or 100 Hz monitor, where the frame timer draws every 40 ms.
    for (const from of [60, 120, 144, 240]) {
      for (const to of [50, 75, 100]) {
        for (const at of [7, 7.5, 8, 8.5]) {
          const { slow } = simulate([{ hz: from, seconds: at }, { hz: to, seconds: 20 }], { wobble: 0.5 });
          expect(slow, `${from} Hz, then ${to} Hz after ${at} s`).toBe(0);
        }
      }
    }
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

  test('the gap the frame timer keeps, and the limit, by screen', () => {
    const cases: [number, number][] = [[60, 1000 / 30], [120, 1000 / 30], [240, 1000 / 30], [50, 40], [75, 40], [100, 40], [144, 5000 / 144], [30, 1000 / 30], [22, 1000 / 30]];
    for (const [hz, gap] of cases) expect(expectedGap(1000 / hz), `${hz} Hz`).toBeCloseTo(gap, 6);
    expect(slowLimit(1000 / 60), 'too slow at 60 Hz: over this many ms on average').toBeCloseTo(38.33, 1);
    expect(slowLimit(1000 / 75), 'too slow at 75 Hz').toBeCloseTo(46, 6);
    // Never weaker than the design's 50 ms, except on screens between 62.5 and 69 Hz, where the frame timer itself
    // draws every third refresh, up to 48 ms apart.
    for (let refresh = 3; refresh <= 100; refresh += 0.01) {
      const between = refresh > 1000 / 69 && refresh < 16;
      expect(slowLimit(refresh), `refresh every ${refresh.toFixed(2)} ms`).toBeLessThanOrEqual(between ? 1.15 * 48 : 50.0001);
    }
  });
});

/** The browser offers frames every `before` ms until the first frame, then every `after` ms. Widths the drawing goes
 *  through once the scene draws, at a screen pixel ratio of `dpr`. */
const BROWSER = [
  { label: 'stays on a 75 Hz screen that keeps up', before: 1000 / 75, after: 1000 / 75, dpr: 1, widths: [360] },
  { label: 'stays on a browser that offers 30 frames a second (as in a power-saving mode)', before: 1000 / 30, after: 1000 / 30, dpr: 1, widths: [360] },
  // 0.85 of the screen's ratio, then the smallest pixel ratio the scene draws at (0.75; src/scene/detail.ts).
  { label: 'drops on a 60 Hz screen whose frames come every 45 ms once the scene draws (22 a second)', before: 1000 / 60, after: 45, dpr: 1, widths: [360, 306, 270] },
  // At a screen ratio of 2: down to 0.4 of it (0.8, 287 pixels), and no further.
  { label: 'drops to 0.4 of the screen ratio at the least', before: 1000 / 60, after: 45, dpr: 2, widths: [] },
];

for (const item of BROWSER) {
  test.describe(() => {
    test.use({ deviceScaleFactor: item.dpr });
    test(`pixel ratio ${item.label}`, async ({ page }) => {
      await page.addInitScript(({ before, after }) => {
        const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) gl[name] = () => undefined;
        const state = { offered: 0, widths: [] as number[] };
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
          const run = waiting;
          waiting = new Map();
          for (const callback of run.values()) {
            try {
              callback(time);
            } catch (error) {
              setTimeout(() => { throw error; });
            }
          }
          if (shown) {
            state.offered++;
            const width = document.querySelector<HTMLCanvasElement>('canvas.scene-canvas')?.width ?? 0;
            if (state.widths.at(-1) !== width) state.widths.push(width);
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
      // Seven of the scene's decisions: seven windows of drawn frames (each one more, for the frame after a new size),
      // at one drawn frame per this many offered.
      const perDrawn = Math.ceil(32 / item.after);
      await page.waitForFunction((count) => (window as unknown as { __pace: { offered: number } }).__pace.offered >= count, 7 * (PACE_WINDOW + 1) * perDrawn + 10, { timeout: 60_000, polling: 100 });
      const widths = await page.evaluate(() => (window as unknown as { __pace: { widths: number[] } }).__pace.widths);
      const final = await sceneCanvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.width);
      if (item.dpr === 1) expect(widths, 'the drawing widths once the scene draws').toEqual(item.widths);
      else {
        expect(widths.length, `the drawing got smaller in steps: ${widths.join(', ')}`).toBeGreaterThan(2);
        // Four steps of 0.15 from 1, as the engine takes them (0.39999…), and three.js rounds the width down: 287.
        let quality = 1;
        for (let step = 0; step < 4; step++) quality -= 0.15;
        expect(final, 'the drawing ends at 0.4 of the screen ratio').toBe(Math.floor(SMALL.width * 2 * quality));
        expect(Math.min(...widths), 'and goes no smaller').toBe(final);
      }
    });
  });
}
