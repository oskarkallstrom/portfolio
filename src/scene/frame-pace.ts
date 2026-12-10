// When the scene's frames come too slowly, the engine lowers the pixel ratio (SPEC.md, "Detail settings"). The design
// lowered it when 45 frames came over 50 ms apart on average: under 20 a second. A scene stuck at 20–25 frames a second,
// as on the owner's laptop, never got there. A plain lower limit can't simply move up either: the frame timer
// (frame-timer.ts) draws on the first refresh at least 32 ms after the last frame, which is every 33.3 ms at 60 or
// 120 Hz but every 40 ms at 50, 75 or 100 Hz, so a 40 ms limit would catch those screens with nothing to gain.
// So the scene learns the screen's refresh from the frames the browser offers, works out the gap the frame timer
// keeps on that screen, and calls its frames too slow when 45 drawn frames average more than 15% over that gap: more
// than 38.3 ms at 60 Hz (under 26 a second) or 46 ms at 75 Hz. When the graphics card can't keep up, the browser
// offers frames less often than the screen refreshes, so the frames the scene draws come further apart.

import { MIN_FRAME_MS } from './frame-timer';

/** Drawn frames averaged for each decision, as in the design. */
export const PACE_WINDOW = 45;
/** How much slower than the frame timer's own gap the average may be before the frames count as too slow. */
export const SLOW_FACTOR = 1.15;
/** Offered frames per refresh estimate: the middle gap of these, so a few late ones don't count. */
const REFRESH_SAMPLE = 15;
/** Longer gaps are a pause, a hidden tab or a stall, not the pace of drawing, and don't count. */
const MAX_GAP_MS = 500;
/** At most 30 a second (AC-42). */
const CAP_MS = 1000 / 30;

/** The gap the frame timer keeps between drawn frames on a screen that refreshes every `refresh` ms: the first
 *  refresh at least 32 ms after the last frame. A browser that offers fewer than 30 frames a second even while the
 *  scene isn't drawing (one in a power-saving mode, say) counts as offering 30. */
export function expectedGap(refresh: number): number {
  const r = Math.min(refresh, CAP_MS);
  return r * Math.ceil(MIN_FRAME_MS / r - 1e-6);
}

export interface PaceWatch {
  /** Every frame the browser offers, at its time. */
  offered(now: number): void;
  /** Every frame the scene draws, from the first on. True when the window of drawn frames it ends came too slowly. */
  drawn(now: number): boolean;
  /** The time since the last drawn frame doesn't count: after a pause, or a frame spent on setup instead of drawing.
   *  (Offered frames keep counting: a long gap among them is one of 15, and only their middle gap counts.) */
  skip(): void;
}

export function createPaceWatch(): PaceWatch {
  /** The shortest middle gap between offered frames so far: the screen's refresh, or as near as the browser came. */
  let refresh = Number.POSITIVE_INFINITY;
  let lastOffered = Number.NaN, lastDrawn = Number.NaN;
  let gaps: number[] = [];
  let sum = 0, count = 0;
  return {
    offered(now) {
      const gap = now - lastOffered;
      lastOffered = now;
      if (!(gap > 0 && gap < MAX_GAP_MS)) return;
      gaps.push(gap);
      if (gaps.length < REFRESH_SAMPLE) return;
      gaps.sort((a, b) => a - b);
      refresh = Math.min(refresh, gaps[gaps.length >> 1]!);
      gaps = [];
    },
    drawn(now) {
      const gap = now - lastDrawn;
      lastDrawn = now;
      if (!(gap > 0 && gap < MAX_GAP_MS)) return false;
      sum += gap;
      count++;
      if (count < PACE_WINDOW) return false;
      const average = sum / count;
      sum = count = 0;
      return Number.isFinite(refresh) && average > SLOW_FACTOR * expectedGap(refresh);
    },
    skip() {
      lastDrawn = Number.NaN;
    },
  };
}
