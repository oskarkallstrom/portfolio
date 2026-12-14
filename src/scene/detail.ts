// The two detail settings (SPEC: "Detail settings", AC-40). Phones and small or weak devices get
// the low setting; everything else gets the full setting, which is the design as it was.

export type Detail = 'full' | 'low';

export interface DetailSettings {
  /** Most trees in the parks. */
  trees: number;
  /** Moving cars and buses. Parked cars don't move and aren't counted. */
  cars: number;
  buses: number;
  pedestrians: number;
  shadows: boolean;
  /** Most screen pixels drawn per CSS pixel. The scene lowers it further when frames come too slowly. */
  maxPixelRatio: number;
}

export const DETAIL: Readonly<Record<Detail, Readonly<DetailSettings>>> = {
  // The design's own numbers: 2,636 trees, 120 cars and 8 buses (128 vehicles), 280 pedestrians.
  full: { trees: 2636, cars: 120, buses: 8, pedestrians: 280, shadows: true, maxPixelRatio: 1.75 },
  // Confirmed by the owner on 2026-12-07: at most 900 trees, 40 vehicles and 90 pedestrians.
  low: { trees: 900, cars: 36, buses: 4, pedestrians: 90, shadows: false, maxPixelRatio: 1.25 },
};

/** What the browser reports about the device. Memory and cores are left out where it doesn't say. */
export interface DeviceInfo {
  /** Viewport width in CSS pixels. */
  width: number;
  /** A touch screen is the main pointer (`(pointer: coarse)`). */
  coarsePointer: boolean;
  /** `navigator.deviceMemory`, in GB. */
  memory?: number;
  /** `navigator.hardwareConcurrency`. */
  cores?: number;
}

/** The low setting for a viewport under 768 px wide, a touch screen as the main pointer, or under
 *  4 GB memory or 4 processor cores where the browser reports them. */
export function detailFor(device: DeviceInfo): Detail {
  if (device.width < 768 || device.coarsePointer) return 'low';
  if (device.memory !== undefined && device.memory < 4) return 'low';
  if (device.cores !== undefined && device.cores < 4) return 'low';
  return 'full';
}

/** The pixel ratio to draw at, as the design works it out: the screen's own, times `quality` (1 at
 *  first, lowered by the scene when frames come too slowly), capped by the setting and by a budget
 *  of pixels per frame, and never under 0.75. */
export function pixelRatioFor(
  screenRatio: number,
  quality: number,
  maxRatio: number,
  width: number,
  height: number,
  budget: number,
): number {
  return Math.max(0.75, Math.min(screenRatio * quality, maxRatio, Math.sqrt(budget / (width * height))));
}
