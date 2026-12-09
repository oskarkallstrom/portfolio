// At most 30 frames a second (AC-42). The browser offers a frame on every screen refresh. The scene
// keeps a schedule of one frame every 33.3 ms and draws on the first refresh that is at most 1.3 ms
// before the scheduled time and at least 32 ms after the last frame it drew, as the design does. The
// 1.3 ms leaves room for refresh times that wobble by a millisecond. On a 60 Hz screen that draws every
// second refresh and on a 120 Hz screen every fourth: 30 a second.
// The schedule, not the last frame, sets the next time, so refreshes that come a little early can't add
// up: four refreshes 8.1 ms apart are 32.4 ms, and counting only from the last frame drew 30.9 a second.
// After a late frame the schedule starts again from that frame, so the scene never draws a burst to
// catch up.

export const MIN_FRAME_MS = 32;

/** The time between frames at 30 a second. */
const PERIOD_MS = 1000 / 30;

export interface FrameTimer {
  /** True when a frame should be drawn at `now` (milliseconds); it then counts as drawn. */
  due(now: number): boolean;
}

export function createFrameTimer(minMs = MIN_FRAME_MS): FrameTimer {
  const early = PERIOD_MS - minMs;
  let last = Number.NEGATIVE_INFINITY;
  let next = Number.NEGATIVE_INFINITY;
  return {
    due(now) {
      if (now - last < minMs || now < next - early) return false;
      next = Math.max(next + PERIOD_MS, now + minMs - early);
      last = now;
      return true;
    },
  };
}
