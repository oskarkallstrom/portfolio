// AC-39's browser part: with the CPU slowed 4×, no main-thread task from navigation until 5 seconds after the scene's
// first frame spends more than 200 ms on the page's own work. The window is the phone Lighthouse's mobile run emulates
// (412 × 823 at a pixel ratio of 1.75, touch), so the scene uses its low setting, as on a phone.
//
// The page's own work is a task's time minus the time the main thread waits for the graphics process to finish its
// commands (Chrome's `ImplementationBase::WaitForCmd`). The test browser has no graphics card, so that process draws on
// the processor (SwiftShader), and each frame then makes the page wait while it finishes the image: measured on
// 2026-12-08, 2.2 s of the 2.3 s first frame was that wait. That wait also holds shader compiles, which a phone's
// graphics driver does too; it is judged on real devices (AC-44 on the owner's phone, and AC-13's Lighthouse run on the
// owner's laptop, which has a graphics card). What is counted: the scene's JavaScript, three.js copying buffers
// and textures for the graphics process (including any stall while the copy waits for room), style, layout and garbage
// collection. Read from a Chrome trace of the page; the trace itself slows the page a little, which only makes the
// check stricter.
import { expect, test } from '@playwright/test';
import { SCENE_PAGE, waitForFirstFrame } from './scene-helpers';

const LIMIT_MS = 200;
const AFTER_FIRST_FRAME_MS = 5000;
const SLOWDOWN = 4;
/** Where the page's main thread waits for the graphics process to finish all the commands sent so far. */
const GRAPHICS_WAIT = 'ImplementationBase::WaitForCmd';

test.use({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });

interface TraceEvent {
  name: string;
  ph: string;
  pid: number;
  tid: number;
  /** Microseconds. */
  ts: number;
  dur?: number;
  args?: { data?: { startTime?: number } };
}
type Slice = TraceEvent & { dur: number };

/** The slices of one thread, as complete events: Chrome writes most as one event, some as a begin and an end. Throws
 *  when an end doesn't match the last open begin, as when the trace lost events: the test must not pass on a broken
 *  trace. */
function slicesOf(events: TraceEvent[], pid: number, tid: number): Slice[] {
  const slices: Slice[] = [];
  const open: TraceEvent[] = [];
  for (const event of events.filter((e) => e.pid === pid && e.tid === tid).sort((a, b) => a.ts - b.ts)) {
    if (event.ph === 'X' && event.dur !== undefined) slices.push(event as Slice);
    else if (event.ph === 'B') open.push(event);
    else if (event.ph === 'E') {
      const begin = open.pop();
      if (!begin || (event.name && event.name !== begin.name))
        throw new Error(`trace: "${event.name}" ends without its begin`);
      slices.push({ ...begin, ph: 'X', dur: event.ts - begin.ts });
    }
  }
  return slices;
}

/** The slices among `slices` that no other slice among them contains (slices of one thread nest, so a slice that
 *  starts before the last kept one ends lies inside it). */
function outermost(slices: Slice[]): Slice[] {
  const kept: Slice[] = [];
  let end = Number.NEGATIVE_INFINITY;
  for (const slice of [...slices].sort((a, b) => a.ts - b.ts || b.dur - a.dur)) {
    if (slice.ts >= end) {
      kept.push(slice);
      end = slice.ts + slice.dur;
    }
  }
  return kept;
}

// @timing: runs on its own, after the other tests (playwright.config.ts).
test('setup never blocks the page for long', { tag: '@timing' }, async ({ page }) => {
  test.setTimeout(180_000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  const events: TraceEvent[] = [];
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...(value as unknown as TraceEvent[])));
  const traced = new Promise<boolean>((resolve) =>
    cdp.once('Tracing.tracingComplete', (done) => resolve(done.dataLossOccurred)),
  );
  // toplevel: the main thread's tasks; gpu: its waits for the graphics process; blink.user_timing: the first frame.
  await cdp.send('Tracing.start', { categories: 'toplevel,gpu,blink.user_timing', transferMode: 'ReportEvents' });

  await page.goto(SCENE_PAGE);
  await waitForFirstFrame(page);
  await expect(page.locator('canvas.scene-canvas'), 'a phone-sized window: the low setting').toHaveAttribute(
    'data-detail',
    'low',
  );
  const firstFrame = await page.evaluate(() => performance.getEntriesByName('scene-first-frame')[0]!.startTime);
  await page.waitForFunction((until) => performance.now() > until, firstFrame + AFTER_FIRST_FRAME_MS, {
    timeout: 60_000,
    polling: 250,
  });
  await cdp.send('Tracing.end');
  expect(await traced, 'the trace lost no events').toBe(false);

  // The first-frame mark is on the page's main thread, and its start time is counted from navigation.
  const mark = events.find((e) => e.name === 'scene-first-frame');
  expect(mark, 'the trace has the first-frame mark').toBeTruthy();
  const navigation = mark!.ts - mark!.args!.data!.startTime! * 1000;
  const until = mark!.ts + AFTER_FIRST_FRAME_MS * 1000;
  const main = slicesOf(events, mark!.pid, mark!.tid);
  const tasks = outermost(
    main.filter((s) => s.name === 'ThreadControllerImpl::RunTask' && s.ts >= navigation && s.ts <= until),
  );
  const waits = main.filter((s) => s.name === GRAPHICS_WAIT);
  expect(tasks.length, "the trace has the page's tasks").toBeGreaterThan(0);

  const measured = tasks.map((task) => {
    const inside = waits.filter((w) => w.ts >= task.ts && w.ts + w.dur <= task.ts + task.dur);
    const waiting = outermost(inside).reduce((sum, w) => sum + w.dur, 0);
    return { task, at: (task.ts - navigation) / 1000, total: task.dur / 1000, own: (task.dur - waiting) / 1000 };
  });
  const long = measured.filter((task) => task.total > 50);
  const worst = long.reduce((a, b) => (b.own > a.own ? b : a), {
    task: undefined as Slice | undefined,
    at: 0,
    total: 0,
    own: 0,
  });
  // For a failure: what the worst task's time went to, by the named steps directly inside it (for reading only).
  const steps = new Map<string, number>();
  const { task: worstTask } = worst;
  if (worstTask) {
    const inside = main.filter(
      (s) => s !== worstTask && s.ts >= worstTask.ts && s.ts + s.dur <= worstTask.ts + worstTask.dur,
    );
    for (const s of outermost(inside)) steps.set(s.name, (steps.get(s.name) ?? 0) + s.dur / 1000);
  }
  const where = [...steps]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, ms]) => `${name} ${Math.round(ms)} ms`)
    .join(', ');
  const longestTotal = Math.max(0, ...long.map((task) => task.total));
  const list = long
    .map((task) => `${Math.round(task.own)} ms own of ${Math.round(task.total)} ms at ${Math.round(task.at)} ms`)
    .join(', ');
  // Printed as well, so a passing run in CI shows how much room is left.
  console.log(
    `AC-39: longest own work ${Math.round(worst.own)} ms (task at ${Math.round(worst.at)} ms); first frame at ${Math.round(firstFrame)} ms`,
  );
  test
    .info()
    .annotations.push(
      { type: 'longest own work', description: `${Math.round(worst.own)} ms (task at ${Math.round(worst.at)} ms)` },
      { type: 'longest task with the wait for the software renderer', description: `${Math.round(longestTotal)} ms` },
    );
  expect(
    worst.own,
    `longest own work ${Math.round(worst.own)} ms; first frame at ${Math.round(firstFrame)} ms; tasks over 50 ms: ${list || 'none'}; ` +
      `inside the worst: ${where || 'no named steps'}`,
  ).toBeLessThanOrEqual(LIMIT_MS);
});
