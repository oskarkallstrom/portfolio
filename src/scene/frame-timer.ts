// At most 30 frames a second (AC-42). The browser offers a frame on every screen refresh. The scene
// draws one only when at least 32 ms have passed since the last one it drew, as the design does; 32 ms
// rather than 33.3 leaves room for refresh times that wobble by a millisecond. On a 60 Hz screen that
// draws every second refresh and on a 120 Hz screen every fourth: 30 a second.
// The design has only the 32 ms rule. On its own it lets refreshes that come a little early add up:
// four refreshes 8.1 ms apart are 32.4 ms, which is 30.9 frames a second. So the scene also keeps a
// schedule that moves on 33.3 ms with each frame drawn, and draws no more than 1.3 ms ahead of it.
// When a frame comes more than 2.7 ms behind the schedule, the schedule starts again from that frame,
// so the scene never draws a burst to catch up. Over any stretch of time, frames n apart are at least
// n × 33.3 ms minus 4 ms apart.

export const MIN_FRAME_MS = 32;

/** The time between frames at 30 a second. */
const PERIOD_MS = 1000 / 30;

export interface FrameTimer {
  /** True when a frame should be drawn at `now` (milliseconds); it then counts as drawn. */
  due(now: number): boolean;
}

export function createFrameTimer(minMs = MIN_FRAME_MS): FrameTimer {
  const early = Math.max(0, PERIOD_MS - minMs);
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
