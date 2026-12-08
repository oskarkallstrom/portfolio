// AC-39's browser part: with the CPU slowed 4×, no single main-thread task from navigation until 5 seconds after the
// scene's first frame lasts longer than 200 ms. The window is the phone Lighthouse's mobile run emulates (412 × 823 at
// a pixel ratio of 1.75, touch), so the scene uses its low setting, as on a phone.
//
// The test browser has no graphics card, so WebGL draws on the processor (SwiftShader). SPEC.md, "Open questions": if
// that renderer, rather than the scene's own code, makes this limit fail, the numbers go to the owner and the check
// stays as it is.
import { expect, test } from '@playwright/test';
import { SCENE_PAGE, waitForFirstFrame } from './scene-helpers';

const LIMIT_MS = 200;
const AFTER_FIRST_FRAME_MS = 5000;
const SLOWDOWN = 4;

test.use({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });

test('setup never blocks the page for long', async ({ page }) => {
  test.setTimeout(180_000);
  // Every task over 50 ms (the browser's "long task"), from the start of the page.
  await page.addInitScript(() => {
    const tasks: { start: number; duration: number }[] = [];
    (window as unknown as { __longTasks: typeof tasks }).__longTasks = tasks;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) tasks.push({ start: entry.startTime, duration: entry.duration });
    }).observe({ type: 'longtask', buffered: true });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });

  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  const firstFrame = await page.evaluate(() => performance.getEntriesByName('scene-first-frame')[0]!.startTime);
  await page.waitForFunction((until) => performance.now() > until, firstFrame + AFTER_FIRST_FRAME_MS, { timeout: 60_000, polling: 250 });
  const tasks = await page.evaluate((until) => {
    const all = (window as unknown as { __longTasks: { start: number; duration: number }[] }).__longTasks;
    return all.filter((task) => task.start <= until);
  }, firstFrame + AFTER_FIRST_FRAME_MS);

  const longest = Math.max(0, ...tasks.map((task) => task.duration));
  const list = tasks.map((task) => `${Math.round(task.duration)} ms at ${Math.round(task.start)} ms`).join(', ');
  expect(longest, `longest task ${Math.round(longest)} ms; first frame at ${Math.round(firstFrame)} ms; tasks over 50 ms: ${list || 'none'}`).toBeLessThanOrEqual(LIMIT_MS);
});
