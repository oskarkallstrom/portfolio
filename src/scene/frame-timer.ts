// At most 30 frames a second (AC-42). The browser offers a frame on every screen refresh; the
// scene draws one only when at least 32 ms have passed since the last one it drew, as the design
// does. 32 ms rather than 33.3 leaves room for refresh times that wobble by a millisecond. On a
// 60 Hz screen that draws every second refresh and on a 120 Hz screen every fourth: 30 a second.

export const MIN_FRAME_MS = 32;

export interface FrameTimer {
  /** True when a frame should be drawn at `now` (milliseconds); it then counts as drawn. */
  due(now: number): boolean;
}

export function createFrameTimer(minMs = MIN_FRAME_MS): FrameTimer {
  let last = Number.NEGATIVE_INFINITY;
  return {
    due(now) {
      if (now - last < minMs) return false;
      last = now;
      return true;
    },
  };
}
