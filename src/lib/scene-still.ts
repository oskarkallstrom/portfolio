// The scene's still image (SPEC.md, "The 3D background"): the opening view, in a day version for the light theme and
// a night version for the dark theme. `npm run scene:still` renders it from the scene engine's first frame with the
// whole city (the view the live scene starts at) into src/assets/scene/, and the build makes the files visitors get.
// This file holds the settings both of them use. Plain data only: the render script reads it with Node.

/** The season the still image shows, chosen in PR 3c: summer, without Christmas decorations. The engine picks the
 *  season from a date, so the script renders this date (local time). */
export const STILL_SEASON = 'summer';
export const STILL_DATE = '2026-07-15T12:00:00';

export type StillMode = 'day' | 'night';
export const STILL_MODES: readonly { name: StillMode; light: boolean }[] = [
  { name: 'day', light: true },
  { name: 'night', light: false },
];

export type StillShape = 'tall' | 'mid' | 'wide';

export interface StillFraming {
  name: StillShape;
  /** The size it is rendered at, in pixels, and the size of the largest file visitors get. */
  width: number;
  height: number;
  /** The smallest window shape (width / height, as a CSS ratio) that gets this framing; the first has none. */
  minAspect?: string;
}

/**
 * Each version comes in three shapes, because the engine frames the opening view by the window's shape (art.ts,
 * `update`), in width per 1 of height: under 0.651 it shows a fixed height; up to 1.15 a fixed width; between 1.15 and
 * 1.42 the same width, shifted to the side; from 1.42 a fixed height, shifted. Each shape is rendered where its range
 * starts (the widest at 2 to 1), and the page crops it to the window around its centre (`background-size: cover`),
 * which gives every window in that range exactly the live scene's first view. Windows wider than 2 to 1 see a slightly
 * closer view. The thresholds are the engine's: tan(0.5) / tan(40°) = 0.651, 1.15, and tan(0.5) / tan(21°) = 1.42317.
 */
export const STILL_FRAMINGS: readonly StillFraming[] = [
  // Phones, tablets upright and other windows up to 1.15 wide per 1 high. 1000 × 1536 is 0.651 to 1.
  { name: 'tall', width: 1000, height: 1536 },
  // Nearly square windows, such as 1024 × 800. Just over 1.15, so the side shift applies, as it does in the engine.
  { name: 'mid', width: 1600, height: 1390, minAspect: '1151/1000' },
  // Most laptop and desktop windows.
  { name: 'wide', width: 2240, height: 1120, minAspect: '142317/100000' },
];

/** The committed source files: WebP from the browser's own encoder at this quality (0–1). */
export const SOURCE_QUALITY = 0.92;

/** What the build makes from each source: AVIF at full size for browsers that can show it, and a smaller WebP for
 *  the rest. Every file stays within AC-43's 150 KB. */
export const STILL_ENCODINGS = [
  { format: 'avif', quality: 40, scale: 1 },
  { format: 'webp', quality: 70, scale: 2 / 3 },
] as const;

export const stillFile = (mode: StillMode, shape: StillShape) => `${mode}-${shape}.webp`;
