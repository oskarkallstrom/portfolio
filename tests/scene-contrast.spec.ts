// AC-38: every text sits within glass or a solid surface and reaches 4.5:1 (3:1 for large text) against its glass over
// every colour the scene has there (measured by `npm run scene:colours`), and the focus rings, the theme switch's knob
// and the pause button's outline and icon reach 3:1 (WCAG 1.4.11). Over the still image on every page (About shows it
// whenever the live scene doesn't run), and over the live scene on About at 360 and 1280 px. The glass must also pass
// over pure black and pure white, so window sizes, crops, seasons and blur amounts that weren't measured can't fail
// either. axe can't judge text over an image, which is why this test exists (AC-10).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { AstroIntegration } from 'astro';
import {
  FIXTURE,
  LIVE_LOOKS,
  LIVE_SIZES,
  STILL_SIZES,
  THEMES,
  asBuilt,
  buildRecord,
  builtFrom,
  glassBlur,
  liveFingerprint,
  measureLive,
  measureStill,
  noteBuild,
  servedStills,
  sizeKey,
  stillColoursFingerprint,
  stillFingerprint,
} from '../scripts/scene-colours.mjs';
import { PAGES } from './helpers';
import { SCENE_PAGE, logFrames, waitForFirstFrame } from './scene-helpers';

type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

interface Fixture {
  still: { fingerprint: unknown; colours: Record<string, Record<string, string[]>> };
  live: { fingerprint: unknown; colours: Record<string, Record<string, string[]>> };
}
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Fixture;

/** One thing to check: a text or a non-text part (a focus ring, the switch's knob, the pause button), its colour, the layers of
 *  see-through or solid colour behind it from the outermost in, and whether those reach glass or a solid surface. */
interface Item {
  what: string;
  kind: 'text' | 'large text' | 'non-text';
  colour: Rgba;
  layers: Rgba[];
  surface: 'glass' | 'solid' | 'none';
  /** Whether the text, or the focus ring, lies within that surface. */
  onSurface: boolean;
}

/** Pure black and pure white, as cells: what any scene could put behind the glass at the extremes. */
const ANY_COLOUR = ['#000000', '#f8f8f8'];

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
/** Blends see-through colours over a background, as the browser does (in sRGB, 0–255). */
const over = (layers: Rgba[], base: Rgb): Rgb =>
  layers.reduce<Rgb>(
    (under, [r, g, b, a]) => [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a)],
    base,
  );
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const hex = (value: string): Rgb => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;

/** The lowest contrast of the item against its layers over any of the colours. Each colour is a cell 8 levels wide
 *  per channel; the background's brightness is lowest at the cell's darker corner and highest at its lighter one, so
 *  the worst case in the cell is at one of the two, or 1:1 when the item's own brightness lies between them. */
function worstContrast(item: Item, colours: string[]): { ratio: number; colour: string } {
  let worst = { ratio: Infinity, colour: '' };
  for (const colour of colours) {
    const dark = hex(colour);
    const light = dark.map((value) => value + 7) as Rgb;
    const low = luminance(over(item.layers, dark));
    const high = luminance(over(item.layers, light));
    const own = (base: Rgb) => luminance(over([item.colour], over(item.layers, base)));
    const lowest = Math.min(ratio(own(dark), low), ratio(own(light), high));
    const between = own(dark) > low && own(light) < high;
    const value = between ? 1 : lowest;
    if (value < worst.ratio) worst = { ratio: value, colour };
  }
  return worst;
}

/** Everything on the page to check, read in the browser. */
async function collect(page: Page): Promise<Item[]> {
  const texts = await page.evaluate(() => {
    const parse = (css: string): [number, number, number, number] => {
      const srgb = css.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/);
      if (srgb)
        return [
          Number(srgb[1]) * 255,
          Number(srgb[2]) * 255,
          Number(srgb[3]) * 255,
          srgb[4] === undefined ? 1 : Number(srgb[4]),
        ];
      const rgb = css.match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/] ?([\d.]+))?\)$/);
      if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
      throw new Error(`can't read the colour ${css}`);
    };
    /** The backgrounds behind an element, from the outermost in, up to the first solid one, and whether `box` lies
     *  within the innermost glass or the solid surface. The page's own background is under the still image, so the
     *  walk stops at <body>. */
    const behind = (start: Element | null, box: DOMRect) => {
      const layers: [number, number, number, number][] = [];
      let surface: 'glass' | 'solid' | 'none' = 'none';
      let surfaceElement: Element | null = null;
      for (let element = start; element && element !== document.body; element = element.parentElement) {
        const style = getComputedStyle(element);
        const background = parse(style.backgroundColor);
        if (background[3] > 0) layers.unshift(background);
        if (background[3] >= 1) {
          surface = 'solid';
          surfaceElement ??= element;
          break;
        }
        const filter = style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter');
        if (!surfaceElement && filter && filter !== 'none') {
          surface = 'glass';
          surfaceElement = element;
        }
      }
      const on = surfaceElement?.getBoundingClientRect();
      const onSurface =
        !!on &&
        box.left >= on.left - 0.5 &&
        box.top >= on.top - 0.5 &&
        box.right <= on.right + 0.5 &&
        box.bottom <= on.bottom + 0.5;
      return { layers, surface, onSurface };
    };
    const shown = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return (
        element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && rect.width > 1 && rect.height > 1
      );
    };
    const describe = (element: Element, what: string, style: CSSStyleDeclaration, box: DOMRect) => {
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const { layers, surface, onSurface } = behind(element, box);
      return { what, kind: large ? 'large text' : 'text', colour: parse(style.color), layers, surface, onSurface };
    };

    const items = [];
    const done = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      const text = node.textContent?.trim();
      if (!element || !text || done.has(element) || !shown(element)) continue;
      done.add(element);
      const range = document.createRange();
      range.selectNodeContents(node);
      items.push(describe(element, `"${text.slice(0, 40)}"`, getComputedStyle(element), range.getBoundingClientRect()));
    }
    // Text drawn by CSS, if any (the principles' numbers were, until 2026-12-10).
    for (const element of document.body.querySelectorAll('*')) {
      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(element, pseudo);
        // Text only: an empty `content: ''` (the glass's rim and sheen, the pause icon's bars) is a shape, not text.
        if (!/^(counter|"\s*[^"\s])/.test(style.content) || style.display === 'none' || !shown(element)) continue;
        items.push(
          describe(
            element,
            `${pseudo} ${style.content} of "${element.textContent?.trim().slice(0, 30)}"`,
            style,
            element.getBoundingClientRect(),
          ),
        );
      }
    }
    // The theme switch's knob: the part that shows the control and its state.
    for (const knob of document.querySelectorAll('.theme-toggle__knob')) {
      if (!shown(knob)) continue;
      const { layers, surface, onSurface } = behind(knob.parentElement, knob.getBoundingClientRect());
      items.push({
        what: 'the theme switch knob',
        kind: 'non-text',
        colour: parse(getComputedStyle(knob).backgroundColor),
        layers,
        surface,
        onSurface,
      });
    }
    // The pause button: its round outline, on what is behind the button, and its icon (pause bars or a play triangle),
    // on the button's own background.
    for (const icon of document.querySelectorAll('.scene-pause__icon')) {
      if (!shown(icon)) continue;
      const box = icon.getBoundingClientRect();
      const outside = behind(icon.parentElement, box);
      items.push({
        what: "the pause button's outline",
        kind: 'non-text',
        colour: parse(getComputedStyle(icon).borderTopColor),
        ...outside,
      });
      const mark = getComputedStyle(icon, '::before');
      const fill = parse(mark.backgroundColor);
      const colour = fill[3] > 0 ? fill : parse(mark.borderLeftColor);
      items.push({ what: "the pause button's icon", kind: 'non-text', colour, ...behind(icon, box) });
    }
    return items;
  });

  // The pause button's outline while the pointer is on it.
  const pause = page.locator('.scene-pause__icon');
  if (await pause.isVisible()) {
    await pause.hover();
    const hovered = await pause.evaluate((icon) => getComputedStyle(icon).borderTopColor);
    const outline = (texts as Item[]).find((item) => item.what === "the pause button's outline")!;
    const rgb = hovered.match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/] ?([\d.]+))?\)$/);
    if (!rgb) throw new Error(`can't read the colour ${hovered}`);
    (texts as Item[]).push({
      ...outline,
      what: "the pause button's outline under the pointer",
      colour: [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])],
    });
    await page.mouse.move(0, 0);
  }

  // Focus rings, as a keyboard user sees them: Tab through the page and read each ring.
  const rings: Item[] = [];
  await page.locator('body').focus();
  for (let stop = 0; stop < 60; stop++) {
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const parse = (css: string): [number, number, number, number] => {
        const rgb = css.match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/] ?([\d.]+))?\)$/);
        if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
        const srgb = css.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/);
        if (srgb)
          return [
            Number(srgb[1]) * 255,
            Number(srgb[2]) * 255,
            Number(srgb[3]) * 255,
            srgb[4] === undefined ? 1 : Number(srgb[4]),
          ];
        throw new Error(`can't read the colour ${css}`);
      };
      const style = getComputedStyle(element);
      const width = parseFloat(style.outlineWidth);
      const offset = parseFloat(style.outlineOffset);
      const rect = element.getBoundingClientRect();
      const reach = offset + width;
      const box = {
        left: rect.left - reach,
        top: rect.top - reach,
        right: rect.right + reach,
        bottom: rect.bottom + reach,
      };
      // A ring drawn outside the element sits on what is behind the element; one drawn inside it, on the element.
      const layers: [number, number, number, number][] = [];
      let surface: 'glass' | 'solid' | 'none' = 'none';
      let surfaceElement: Element | null = null;
      for (
        let at: Element | null = offset >= 0 ? element.parentElement : element;
        at && at !== document.body;
        at = at.parentElement
      ) {
        const s = getComputedStyle(at);
        const background = parse(s.backgroundColor);
        if (background[3] > 0) layers.unshift(background);
        if (background[3] >= 1) {
          surface = 'solid';
          surfaceElement ??= at;
          break;
        }
        const filter = s.backdropFilter || s.getPropertyValue('-webkit-backdrop-filter');
        if (!surfaceElement && filter && filter !== 'none') {
          surface = 'glass';
          surfaceElement = at;
        }
      }
      const on = surfaceElement?.getBoundingClientRect();
      // On glass, the ring must also stay inside the border, where the glass's lit rim is drawn (SPEC.md, "The look").
      const edge = surface === 'glass' && surfaceElement ? getComputedStyle(surfaceElement) : null;
      const [left, top, right, bottom] = edge
        ? [edge.borderLeftWidth, edge.borderTopWidth, edge.borderRightWidth, edge.borderBottomWidth].map(parseFloat)
        : [0, 0, 0, 0];
      const inside =
        !!on &&
        box.left >= on.left + left - 0.5 &&
        box.top >= on.top + top - 0.5 &&
        box.right <= on.right - right + 0.5 &&
        box.bottom <= on.bottom - bottom + 0.5;
      const name = (element.textContent?.trim() || element.getAttribute('aria-label') || element.tagName).slice(0, 40);
      return {
        what: `focus ring of "${name}"`,
        kind: 'non-text' as const,
        visible: style.outlineStyle !== 'none' && width > 0,
        colour: parse(style.outlineColor),
        layers,
        surface,
        onSurface: inside,
        key: element.outerHTML.slice(0, 120),
      };
    });
    if (!ring) break;
    if (rings.some((item) => (item as Item & { key: string }).key === ring.key)) break;
    expect(ring.visible, `${ring.what} is visible`).toBe(true);
    rings.push(ring);
  }
  return [...(texts as Item[]), ...rings];
}

/** What "scene colours are up to date" compares the measured still image's fingerprint with: the source in `source`
 *  and the files and CSS the build in `dist` serves. */
const stillNow = (source?: string, dist = 'dist') => stillColoursFingerprint(dist, source);

test('scene colours are up to date', () => {
  // If this fails, the scene, the still image, their settings, its served files and CSS or the glass blur changed: run
  // `npm run build`, then `npm run scene:colours`, and commit tests/fixtures/scene-colours.json.
  // The served files and CSS are read from dist/, so it must be a build of the source as it is, unchanged since
  // (`npm test` builds first).
  expect(builtFrom('dist'), 'dist/ was built from the source as it is: run `npm run build`').toEqual(
    stillFingerprint(),
  );
  expect(asBuilt('dist'), 'dist/ still holds what that build wrote: run `npm run build`').toBe(true);
  expect(fixture.still.fingerprint, 'the measured colours match the still image and the glass blur').toEqual(
    stillNow(),
  );
  expect(fixture.live?.fingerprint, 'the measured colours match the live scene and the glass blur').toEqual(
    liveFingerprint(),
  );
});

test('measuring the still image refuses a build with another glass blur', async () => {
  // The still image is measured from dist/, but its fingerprint takes the blur from src/styles/global.css. A dist/ built
  // before the blur changed would give the old blur's colours under the new blur's name, and the test above would pass on
  // them. Here: a copy of dist/ with the blur from before PR 27.
  test.setTimeout(120_000);
  const stale = 'blur(16px) saturate(1.7)';
  expect(stale, 'the stale blur differs from the one in global.css').not.toBe(glassBlur());
  const dist = mkdtempSync(join(tmpdir(), 'stale-dist-'));
  try {
    cpSync('dist', dist, { recursive: true });
    const file = join(dist, 'privacy', 'index.html');
    const html = readFileSync(file, 'utf8');
    expect(html, 'the built privacy page sets --blur').toMatch(/--blur:/);
    writeFileSync(file, html.replace(/--blur:[^;}]*/g, `--blur:${stale}`));
    // Noted as built from the source as it is (the note of each build checks the blur too), so measuring gets past the
    // note and stops on the blur the built page has.
    noteBuild(dist, builtFrom('dist')!);
    const refusal = await measureStill(dist).then(
      () => 'measured',
      (error: Error) => error.message,
    );
    expect(refusal, 'measuring stops').toContain('run `npm run build` first');
    expect(refusal, 'on the blur the built page has').toContain(
      `has the glass blur ${stale}, but src/styles/global.css has ${glassBlur()}`,
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
    rmSync(buildRecord(dist), { force: true });
  }
});

test('measuring the live scene again gives the same colours', async () => {
  // The live scene is measured at fixed times on its own clock, not whenever the machine gets there, so measuring again
  // gives the same colours and a new measurement's diff shows only what changed. A small part of it, twice: the rain and
  // traffic of autumn at night on a phone, at the opening view and at the window (with the head model).
  test.setTimeout(300_000);
  const part = {
    themes: ['dark'],
    sizes: LIVE_SIZES.filter((size) => size.width === 360),
    looks: LIVE_LOOKS.filter((look) => look.name === 'autumn'),
    positions: 2,
  } as const;
  const first = await measureLive(part);
  const second = await measureLive(part);
  expect(first.dark?.['360']?.length, 'the scene drew').toBeGreaterThan(20);
  expect(second, 'the same colours both times').toEqual(first);
});

test('the build notes what the still image was built from', () => {
  // `npm test` builds first, so dist/ was built from the source as it is: measuring it must not stop.
  expect(builtFrom('dist'), "dist/'s note matches the still image's fingerprint").toEqual(stillFingerprint());
});

/** A copy of everything the still image's fingerprint reads, in a temporary folder, so a test can change one of them
 *  without touching the real files. */
function copyOfStillInputs() {
  const source = mkdtempSync(join(tmpdir(), 'still-inputs-'));
  const paths = [
    'src/assets/scene',
    'src/components/SceneStill.astro',
    'src/lib/scene-still.ts',
    'src/styles/global.css',
    'node_modules/astro/package.json',
    'node_modules/sharp/package.json',
  ];
  for (const path of paths) cpSync(path, join(source, path), { recursive: true });
  return source;
}

const newVersion = (bytes: Buffer) =>
  Buffer.from(JSON.stringify({ ...JSON.parse(bytes.toString('utf8')), version: '0.0.1-changed' }));
const versionOf = (name: string) =>
  JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')).version as string;

test('measuring the still image refuses a build from other inputs', async () => {
  // The rest of the still image's fingerprint is also taken from the source while its colours come from dist/: the
  // images, the code and CSS that show them, and the Astro and sharp versions that encode the served files. Here dist/
  // is the build `npm test` made, measured against a copy of its inputs with one of them changed, as when one changes
  // after `npm run build`. Measuring must stop and name that one input, and only that one.
  test.setTimeout(180_000);
  const changes: { file: string; names: string; change: (bytes: Buffer) => Buffer }[] = [
    {
      file: 'src/assets/scene/day-wide.webp',
      names: 'src/assets/scene/day-wide.webp',
      change: (bytes) => Buffer.concat([bytes, Buffer.from([0])]),
    },
    {
      file: 'src/components/SceneStill.astro',
      names: 'src/components/SceneStill.astro',
      change: (bytes) => Buffer.concat([bytes, Buffer.from('\n')]),
    },
    {
      file: 'src/lib/scene-still.ts',
      names: 'src/lib/scene-still.ts',
      change: (bytes) => Buffer.concat([bytes, Buffer.from('\n')]),
    },
    {
      file: 'src/styles/global.css',
      names: 'the .scene-still rule in src/styles/global.css',
      change: (bytes) =>
        Buffer.from(bytes.toString('utf8').replace(/(\n\.scene-still \{[^}]*background-position:) center;/, '$1 top;')),
    },
    {
      file: 'node_modules/astro/package.json',
      names: `astro (built with ${versionOf('astro')}, now 0.0.1-changed)`,
      change: newVersion,
    },
    {
      file: 'node_modules/sharp/package.json',
      names: `sharp (built with ${versionOf('sharp')}, now 0.0.1-changed)`,
      change: newVersion,
    },
  ];
  for (const { file, names, change } of changes) {
    const source = copyOfStillInputs();
    try {
      const before = readFileSync(join(source, file));
      const after = change(before);
      expect(after.equals(before), `the change to ${file} changes it`).toBe(false);
      writeFileSync(join(source, file), after);
      const refusal = await measureStill('dist', { source }).then(
        () => 'measured',
        (error: Error) => error.message,
      );
      expect(refusal, `measuring stops when ${file} changed`).toContain('run `npm run build` first');
      expect(refusal, `and names what changed`).toContain(`the source has (${names}): run`);
    } finally {
      rmSync(source, { recursive: true, force: true });
    }
  }
});

test('measuring the still image refuses a dist/ that changed after its build', async () => {
  // The note belongs to the build folder, so files that land in dist/ afterwards would be measured under its inputs: a
  // build that writes no note (one made on a branch from before the note existed) or files copied in. Here: a copy of
  // dist/ with dist/'s note, whose day and night images for wide windows are swapped, as an older build might leave it.
  test.setTimeout(180_000);
  const dist = mkdtempSync(join(tmpdir(), 'replaced-dist-'));
  try {
    cpSync('dist', dist, { recursive: true });
    cpSync(buildRecord('dist'), buildRecord(dist));
    const images = readdirSync(join(dist, '_astro'));
    const [day, night] = ['day', 'night'].map((mode) =>
      join(
        dist,
        '_astro',
        images.find((file) => file.startsWith(`${mode}-wide.`) && file.endsWith('.avif'))!,
      ),
    );
    const [dayBytes, nightBytes] = [readFileSync(day!), readFileSync(night!)];
    writeFileSync(day!, nightBytes);
    writeFileSync(night!, dayBytes);
    const refusal = await measureStill(dist).then(
      () => 'measured',
      (error: Error) => error.message,
    );
    expect(refusal, 'measuring stops').toContain('run `npm run build` first');
    expect(refusal, 'and says why').toContain("isn't the build its note describes");
  } finally {
    rmSync(dist, { recursive: true, force: true });
    rmSync(buildRecord(dist), { force: true });
  }
});

test('a build after an Astro or sharp update encodes the images again', async () => {
  // Astro keeps the images it encodes in its cache folder (node_modules/.astro/assets/) and reuses them by source file
  // and settings only, so after an update a build would serve the old versions' files under the new versions' names.
  // The build must empty that cache when the Astro or sharp version changes. Run on a cache in a temporary folder,
  // through the integration astro.config.mjs uses.
  const { default: config } = await import('../astro.config.mjs');
  const integration = (config.integrations ?? [])
    .flat()
    .find((item): item is AstroIntegration => !!item && item.name === 'scene-still-build');
  expect(integration, 'astro.config.mjs builds with the scene-still-build integration').toBeTruthy();
  expect(config.integrations?.at(-1), 'as its last integration, so a build that fails leaves no note').toBe(
    integration,
  );
  // `npm test` built the site, and Astro keeps its encoded images in the cache folder this integration empties.
  expect(
    readdirSync('node_modules/.astro/assets'),
    "the still images' encodes are in Astro's cache folder",
  ).toContainEqual(expect.stringMatching(/^day-wide\..+\.avif$/));
  const hooks = integration!.hooks as Record<string, (options: unknown) => Promise<void> | void>;
  const cache = mkdtempSync(join(tmpdir(), 'astro-cache-'));
  const cached = join(cache, 'assets', 'day-wide.Ab12Cd34_Ef56.avif');
  const encoder = join(cache, 'scene-still', 'encoder.json');
  const buildStart = async () => {
    await hooks['astro:config:done']!({
      config: { cacheDir: pathToFileURL(cache + sep), outDir: pathToFileURL(join(cache, 'out') + sep) },
    });
    await hooks['astro:build:start']!({});
  };
  const encodeOne = () => {
    mkdirSync(dirname(cached), { recursive: true });
    writeFileSync(cached, 'an encoded image');
  };
  try {
    await buildStart();
    encodeOne();
    await buildStart();
    expect(existsSync(cached), 'with the same versions, the next build reuses the cache').toBe(true);
    for (const name of ['astro', 'sharp']) {
      const versions = JSON.parse(readFileSync(encoder, 'utf8'));
      expect(versions[name], `the cache names the ${name} version that filled it`).toBe(versionOf(name));
      writeFileSync(encoder, JSON.stringify({ ...versions, [name]: '0.0.1-older' }));
      await buildStart();
      expect(existsSync(cached), `after a ${name} update, the next build encodes the images again`).toBe(false);
      encodeOne();
    }
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test('an Astro or sharp update that encodes the same files needs no new measurement', () => {
  // The still image's colours are measured from the files the build serves, so an update that encodes them byte for byte
  // as before changes nothing on screen (as Astro 7.4.13 to 7.4.14 did). Here: dist/ as `npm test` built it, against a
  // copy of its inputs with the Astro or the sharp version changed.
  for (const name of ['astro', 'sharp']) {
    const source = copyOfStillInputs();
    try {
      const file = join(source, 'node_modules', name, 'package.json');
      writeFileSync(file, newVersion(readFileSync(file)));
      expect(
        stillNow(source),
        `after a ${name} update that encodes the same files, the colours are still up to date`,
      ).toEqual(fixture.still.fingerprint);
    } finally {
      rmSync(source, { recursive: true, force: true });
    }
  }
});

test('a still image served differently needs a new measurement', () => {
  // The other way round: when the still image's served files or the built CSS that places them differ from what was
  // measured (an update that builds them differently, or anything else), the colours are out of date, whatever the Astro
  // and sharp versions. Here: copies of dist/ with one byte added to a served file, with a served file missing, and with
  // the image placed at the top of the window instead of the centre.
  const served = Object.keys(servedStills('dist'));
  expect(served, 'dist/ serves an AVIF and a WebP file for each of the six source images').toHaveLength(12);
  expect(stillNow(), 'dist/ is what was measured').toEqual(fixture.still.fingerprint);
  for (const change of ['one byte added to a file', 'a file missing', 'the image placed differently'] as const) {
    const dist = mkdtempSync(join(tmpdir(), 'rebuilt-dist-'));
    try {
      cpSync('dist', dist, { recursive: true });
      const file = join(
        dist,
        '_astro',
        served.find((name) => name.startsWith('day-wide.') && name.endsWith('.avif'))!,
      );
      const page = join(dist, 'privacy', 'index.html');
      if (change === 'one byte added to a file')
        writeFileSync(file, Buffer.concat([readFileSync(file), Buffer.from([0])]));
      else if (change === 'a file missing') rmSync(file);
      else {
        const html = readFileSync(page, 'utf8');
        expect(html, 'the built page centres the still image').toMatch(/\.scene-still\{[^}]*background-position:50%/);
        writeFileSync(page, html.replace(/(\.scene-still\{[^}]*background-position:)50%/, '$1top'));
      }
      expect(stillNow(undefined, dist), `with ${change}, the colours are out of date`).not.toEqual(
        fixture.still.fingerprint,
      );
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  }
});

// The glass's light inside it (SPEC.md, "The look"): the highlight along its top edge and the sheen are painted over the
// glass's own colour, which the checks below read. They can't lower contrast when each is white or clear and everything
// drawn on that glass is darker than the glass over black, since a lighter background only raises the contrast of
// darker text. Checked in each theme, the dark theme chosen with the switch included (separate CSS rules).
for (const theme of [
  { label: 'light', device: 'light', saved: null },
  { label: 'dark', device: 'dark', saved: null },
  { label: 'chosen dark', device: 'light', saved: 'dark' },
] as const) {
  test(`the light inside the glass can only raise contrast (${theme.label} theme)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme.device });
    if (theme.saved) await page.addInitScript((value) => localStorage.setItem('theme', value), theme.saved);
    const failures: string[] = [];
    let lit = 0;
    let glass = 0;
    for (const { name, path } of PAGES) {
      await page.goto(path);
      const found = await page.evaluate(() => {
        const parse = (css: string): [number, number, number, number] => {
          const hex = css.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
          if (hex) return [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16), 1];
          const srgb = css.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/);
          if (srgb)
            return [
              Number(srgb[1]) * 255,
              Number(srgb[2]) * 255,
              Number(srgb[3]) * 255,
              srgb[4] === undefined ? 1 : Number(srgb[4]),
            ];
          const rgb = css.match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/] ?([\d.]+))?\)$/);
          if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
          throw new Error(`can't read the colour ${css}`);
        };
        const colours = (css: string) =>
          [...css.matchAll(/rgba?\([^)]*\)|color\(srgb [^)]*\)/g)].map((match) => parse(match[0]));
        const channel = (value: number) => {
          const c = value / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const luminance = ([r, g, b]: number[]) => 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
        /** Layers of colour over black, from the outermost in. */
        const overBlack = (layers: [number, number, number, number][]) =>
          layers.reduce(
            (under, [r, g, b, a]) => [
              r * a + under[0]! * (1 - a),
              g * a + under[1]! * (1 - a),
              b * a + under[2]! * (1 - a),
            ],
            [0, 0, 0],
          );
        const root = getComputedStyle(document.documentElement);
        const tokens = ['--text', '--muted', '--accent'].map((name) => ({
          name,
          colour: parse(root.getPropertyValue(name).trim()),
        }));

        const failures: string[] = [];
        let lit = 0;
        const all = [...document.querySelectorAll('.glass')];
        for (const [index, glass] of all.entries()) {
          const style = getComputedStyle(glass);
          const inset = style.boxShadow.split(/,(?![^(]*\))/).filter((shadow) => /\binset\b/.test(shadow));
          const light = [
            ...colours(getComputedStyle(glass, '::after').backgroundImage),
            ...inset.flatMap(colours),
          ].filter(([, , , a]) => a > 0);
          if (light.length === 0) continue;
          lit++;
          const where = `glass ${index + 1} (${glass.className})`;
          for (const [r, g, b, a] of light) {
            if (Math.min(r, g, b) < 254.5)
              failures.push(`${where}: its light rgba(${r}, ${g}, ${b}, ${a}) isn't white`);
          }
          const glassColour = parse(style.backgroundColor);
          const floor = luminance(overBlack([glassColour]));
          for (const { name, colour } of tokens) {
            if (luminance(colour) >= floor) failures.push(`${where}: ${name} isn't darker than the glass over black`);
          }
          // Every text on this glass, unless it sits on a solid surface inside it (a solid button covers the light).
          const walker = document.createTreeWalker(glass, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const element = node.parentElement;
            if (!element || !node.textContent?.trim() || element.closest('.glass') !== glass) continue;
            const layers: [number, number, number, number][] = [];
            let solid = false;
            for (let at: Element | null = element; at && at !== glass; at = at.parentElement) {
              const background = parse(getComputedStyle(at).backgroundColor);
              if (background[3] >= 1) solid = true;
              if (background[3] > 0) layers.unshift(background);
            }
            if (solid) continue;
            const text = parse(getComputedStyle(element).color);
            if (luminance(text) >= luminance(overBlack([glassColour, ...layers]))) {
              failures.push(
                `${where}: "${node.textContent.trim().slice(0, 30)}" isn't darker than its glass over black`,
              );
            }
          }
        }
        return { failures, lit, glass: all.length };
      });
      failures.push(...found.failures.map((failure) => `${name}: ${failure}`));
      lit += found.lit;
      glass += found.glass;
    }
    expect(glass, 'glass checked').toBeGreaterThan(10);
    // The light theme lights the inside of its glass; the dark theme keeps it clear (SPEC.md, "The look").
    expect(lit, 'glass with light inside').toBe(theme.label === 'light' ? glass : 0);
    expect(failures, `${failures.length} failures`).toEqual([]);
  });
}

/** Checks every item on the page against the colours behind its glass; returns what fails. */
async function check(page: Page, name: string, colours: string[]) {
  const failures: string[] = [];
  const items = await collect(page);
  for (const item of items) {
    if (item.surface === 'none') {
      failures.push(`${name}: ${item.what} sits straight on the scene, not on glass or a solid surface`);
      continue;
    }
    if (!item.onSurface) failures.push(`${name}: ${item.what} reaches past its ${item.surface} surface`);
    const needed = item.kind === 'text' ? 4.5 : 3;
    const worst = worstContrast(item, item.surface === 'solid' ? ['#000000'] : [...colours, ...ANY_COLOUR]);
    if (worst.ratio < needed)
      failures.push(
        `${name}: ${item.what} (${item.kind}) ${worst.ratio.toFixed(2)}:1 over ${worst.colour}, needs ${needed}:1`,
      );
  }
  return { failures, checked: items.length, items };
}

for (const theme of THEMES) {
  for (const size of STILL_SIZES) {
    test(`text over the scene passes AA (${theme} theme, ${size.width})`, async ({ page }) => {
      const colours = fixture.still.colours[theme]?.[sizeKey(size)];
      expect(colours?.length, `measured colours for ${theme} at ${sizeKey(size)}`).toBeGreaterThan(20);
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: theme });
      const failures: string[] = [];
      let checked = 0;
      for (const { name, path } of PAGES) {
        await page.goto(path);
        const result = await check(page, name, colours!);
        failures.push(...result.failures);
        checked += result.checked;
      }
      expect(checked, 'texts and rings checked').toBeGreaterThan(50);

      // About with the live scene running, against the live scene's colours at this width.
      const live = LIVE_SIZES.find((item) => item.width === size.width);
      if (live) {
        test.setTimeout(180_000);
        const liveColours = fixture.live?.colours[theme]?.[String(live.width)];
        expect(liveColours?.length, `measured live colours for ${theme} at ${live.width}`).toBeGreaterThan(20);
        await page.setViewportSize({ width: live.width, height: live.height });
        // The setting the colours were measured with: the window's width decides it, not the machine's memory or cores.
        await page.addInitScript(() => {
          Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 8 });
          Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { configurable: true, get: () => 8 });
        });
        // The colours come from the fixture, not from the canvas, so the scene's WebGL draw calls are counted but not
        // carried out: the software renderer can take several seconds a frame at 1280 px (in CI), and the page can't
        // respond to the checks until the frame is done.
        await logFrames(page, { draw: false });
        await page.goto(SCENE_PAGE);
        await waitForFirstFrame(page);
        await expect(page.locator('canvas.scene-canvas'), `the ${live.detail} setting`).toHaveAttribute(
          'data-detail',
          live.detail,
        );
        const result = await check(page, 'About with the live scene', liveColours!);
        failures.push(...result.failures);
        const whats = result.items.map((item) => item.what);
        for (const part of [
          "the pause button's outline",
          "the pause button's outline under the pointer",
          "the pause button's icon",
          'focus ring of "Pause background"',
        ]) {
          expect(whats, `checked: ${part}`).toContain(part);
        }
      }
      expect(failures, `${failures.length} failures`).toEqual([]);
    });
  }
}
