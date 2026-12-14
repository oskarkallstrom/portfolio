// Measures the colours text can sit on over the scene (AC-38), for tests/scene-contrast.spec.ts: `npm run
// scene:colours` after `npm run build`. Everything is measured in each theme's mode (day for light, night for dark),
// under a full-window layer filtered like the glass (its whole `--blur`: blur and colour boost), and every distinct
// colour is kept, rounded to 32 levels per channel.
// - The still image: the built page with only the still image, at each window size. Since the image is fixed while the
//   page scrolls, any part of it can end up behind any glass.
// - The live scene: the scene's own code, served with Vite (which Astro brings) and run in headless Chromium on the
//   software renderer, at 360 px with the low setting and 1280 px with the full setting (forced, whatever machine runs
//   it), in each look (the four seasons and Christmas), at 10 scroll positions from the opening view to the window.
//   The camera goes straight to each position (no easing), so each frame is at its position; only after the camera has
//   lifted over a roof does it come back down smoothly, so a frame can show it a little higher, as a visitor who scrolls
//   quickly sees it. From the room on (scroll progress 0.4) every frame shows the owner's head model, when there is one
//   in src/assets/personal/.
//   The page's clock is a fake one that moves only when the script moves it, and each position is shown at a fixed time
//   on the scene's clock (LIVE_CLOCK), so measuring again gives the same colours, however fast the machine draws.
//
// Each colour is stored as the darker corner of its cell, 8 levels wide per channel ("#08f010" covers 8–15, 240–247,
// 16–23). The test checks each text against both corners and keeps the worse, so every colour is rounded toward the
// worse contrast for that text. A fingerprint of everything the colours depend on makes the test fail when any of it
// changes without measuring again.
//
// The still image's colours are measured from dist/, so each build notes what its still image was built from (stillBuild,
// in astro.config.mjs), and the measuring stops when that differs from the source. Their fingerprint names the served
// files the build encoded and the built CSS that places them, not the Astro and sharp versions that built them: an
// update that builds the same files and CSS changes nothing on screen, so it needs no new measurement.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const repo = fileURLToPath(new URL('..', import.meta.url));
export const FIXTURE = 'tests/fixtures/scene-colours.json';

/** The window sizes measured: a phone (the tall image), a nearly square window (the middle one) and a laptop (the
 *  wide one). AC-38 names 360 and 1280 px wide; 1024 covers the third shape. */
export const STILL_SIZES = [
  { width: 360, height: 800 },
  { width: 1024, height: 880 },
  { width: 1280, height: 800 },
];
export const THEMES = /** @type {const} */ (['light', 'dark']);
export const sizeKey = (/** @type {{ width: number, height: number }} */ size) => `${size.width}x${size.height}`;

/** The live scene's window sizes, each with the detail setting the script forces: a phone and a laptop. */
export const LIVE_SIZES = /** @type {const} */ ([
  { width: 360, height: 800, detail: 'low' },
  { width: 1280, height: 800, detail: 'full' },
]);
/** The live scene's looks: the four seasons and Christmas, each on a date in the middle of it, at noon. */
export const LIVE_LOOKS = /** @type {const} */ ([
  { name: 'winter', date: '2027-02-10T12:00:00' },
  { name: 'spring', date: '2026-04-15T12:00:00' },
  { name: 'summer', date: '2026-07-15T12:00:00' },
  { name: 'autumn', date: '2026-10-15T12:00:00' },
  { name: 'Christmas', date: '2026-12-20T12:00:00' },
]);
/** Scroll positions, evenly spaced from the top of the page (the opening view) to the bottom (the window). */
export const SCROLL_POSITIONS = 10;
/** The scene's clock while it is measured, counted from the first frame with the whole city. Each scroll position gets
 *  `framesPerPosition` frames, `frameGapMs` apart, and its screenshot shows the last: the positions are shown 10, 20 …
 *  100 seconds into the scene. In that time the camera turns slowly at the top of the page and the clouds and the figure
 *  move. The scene moves traffic, people, rain, snow and leaves at most 0.1 s in one frame (engine.ts), so they move
 *  0.2 s per position. Frames more than half a second apart also count as a pause, not as slow drawing (frame-pace.ts),
 *  so the scene never lowers its drawing size while it is measured. */
export const LIVE_CLOCK = /** @type {const} */ ({ framesPerPosition: 2, frameGapMs: 5000 });

const sha256 = (/** @type {Buffer | string} */ bytes) => createHash('sha256').update(bytes).digest('hex');
const version = (/** @type {string} */ name, root = repo) =>
  JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
/** The versions of Astro and sharp, which encode the still image's served files. */
const encoderVersions = (root = repo) => ({ astro: version('astro', root), sharp: version('sharp', root) });

// The source is read from this repo; the tests pass a copy of it (`root`, `source`) to change one input without
// touching the real files.

/** The glass blur, from global.css (`--blur`). */
export function glassBlur(root = repo) {
  const css = readFileSync(join(root, 'src/styles/global.css'), 'utf8');
  const blur = css.match(/--blur:\s*([^;]+);/)?.[1]?.trim();
  if (!blur) throw new Error('no --blur in src/styles/global.css');
  return blur;
}

/** What the still image is built from: the source images, their settings and the code that shows them (which file, how
 *  it's cropped), the versions of Astro and sharp that encode the served files, and the glass blur. Each build notes it,
 *  so a build from other inputs isn't measured. */
export function stillFingerprint(root = repo) {
  const css = readFileSync(join(root, 'src/styles/global.css'), 'utf8');
  const rule = css.match(/\n\.scene-still \{[^}]*\}/)?.[0];
  if (!rule) throw new Error('no .scene-still rule in src/styles/global.css');
  const files = [
    'src/lib/scene-still.ts',
    'src/components/SceneStill.astro',
    ...readdirSync(join(root, 'src/assets/scene'))
      .sort()
      .map((name) => `src/assets/scene/${name}`),
  ];
  return {
    files: Object.fromEntries(files.map((file) => [file, sha256(readFileSync(join(root, file)))])),
    stillRule: sha256(rule),
    encoder: encoderVersions(root),
    blur: glassBlur(root),
  };
}

/** The still image's served files in the build in `distDir`, by name, with their SHA-256: every image in `_astro/` that
 *  Astro encoded from one of src/assets/scene/'s images (it names each after its source, as in `day-wide.<hash>.avif`). */
export function servedStills(distDir = join(repo, 'dist'), root = repo) {
  const sources = readdirSync(join(root, 'src/assets/scene')).map((name) => name.slice(0, name.lastIndexOf('.')));
  const assets = join(distDir, '_astro');
  const names = existsSync(assets) ? readdirSync(assets) : [];
  const served = names
    .filter((name) => /\.(avif|webp|png|jpe?g)$/.test(name) && sources.includes(name.split('.')[0] ?? ''))
    .sort();
  const missing = sources.filter((source) => !served.some((name) => name.split('.')[0] === source));
  if (missing.length)
    throw new Error(
      `${distDir} serves no file made from ${missing.map((source) => `src/assets/scene/${source}`).join(', ')}: run \`npm run build\` first`,
    );
  return Object.fromEntries(served.map((name) => [name, sha256(readFileSync(join(assets, name)))]));
}

/** The page `measureStill` measures the still image on. */
const MEASURED_PAGE = 'privacy';

/** The built CSS that places the still image on the measured page in `distDir`, by SHA-256: every rule whose selector
 *  names `.scene-still` (which file for which theme and window shape, how it's sized and positioned), with the at-rules
 *  around it. Its source is in the still image's fingerprint, but a toolchain update could build it differently. */
export function servedStillCss(distDir = join(repo, 'dist')) {
  const page = join(distDir, MEASURED_PAGE, 'index.html');
  const html = readFileSync(page, 'utf8');
  /** @type {string[]} */
  const rules = [];
  for (const [, css = ''] of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    /** @type {{ prelude: string, from: number }[]} */
    const open = [];
    let start = 0;
    for (let i = 0; i < css.length; i++) {
      if (css[i] === '{') {
        open.push({ prelude: css.slice(start, i).split(';').pop()?.trim() ?? '', from: i + 1 });
        start = i + 1;
      } else if (css[i] === '}') {
        const block = open.pop();
        if (block?.prelude.includes('scene-still'))
          rules.push(
            [...open.map((outer) => outer.prelude), `${block.prelude}{${css.slice(block.from, i)}}`].join(' '),
          );
        start = i + 1;
      }
    }
  }
  if (!rules.length) throw new Error(`${page} has no .scene-still rule: run \`npm run build\` first`);
  return sha256(rules.join('\n'));
}

/** What the still image's measured colours depend on: what it's built from (stillFingerprint), with the served files the
 *  build in `distDir` encoded and the built CSS that places them, in place of the Astro and sharp versions that built
 *  them. The colours are measured from those files (the AVIF ones, which Chromium picks; browsers without AVIF get the
 *  WebP ones) as that CSS places them, so an update that builds them byte for byte as before needs no new measurement,
 *  and any change to them does. */
export function stillColoursFingerprint(distDir = join(repo, 'dist'), root = repo) {
  const { encoder: _encoder, ...built } = stillFingerprint(root);
  return { ...built, served: servedStills(distDir, root), servedCss: servedStillCss(distDir) };
}

// Astro's cache folder: its default, which astro.config.mjs keeps. Never part of the build, so nothing in it is served.
const ASTRO_CACHE = join(repo, 'node_modules', '.astro');

/** Where the build notes what the still image in `outDir` was built from: one file per build folder, since other
 *  builds (a CV PDF test) go to other folders. */
export function buildRecord(/** @type {string} */ outDir, cacheDir = ASTRO_CACHE) {
  return join(cacheDir, 'scene-still', `${sha256(resolve(outDir)).slice(0, 16)}.json`);
}

/** One fingerprint of every file in a build folder, by path and content: whether the folder is still what a build
 *  wrote there. */
function contentsOf(/** @type {string} */ dir) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
  return sha256(files.map((file) => `${file} ${sha256(readFileSync(join(dir, file)))}`).join('\n'));
}

/** Notes, for the build folder `outDir`, the still image's fingerprint it was built from and what the folder holds. */
export function noteBuild(
  /** @type {string} */ outDir,
  /** @type {ReturnType<typeof stillFingerprint>} */ inputs,
  cacheDir = ASTRO_CACHE,
) {
  const file = buildRecord(outDir, cacheDir);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({ outDir: resolve(outDir), inputs, contents: contentsOf(outDir) }, null, 2) + '\n',
  );
}

/** The note a finished build left for `outDir`, or undefined. */
function noteFor(/** @type {string} */ outDir) {
  try {
    return JSON.parse(readFileSync(buildRecord(outDir), 'utf8'));
  } catch {
    return undefined;
  }
}

/** The still image's fingerprint as it was when the build in `outDir` started, or undefined when no finished build
 *  noted one. */
export const builtFrom = (/** @type {string} */ outDir) => noteFor(outDir)?.inputs;

/** Whether the build folder `outDir` still holds what its build wrote there, as its note describes. */
export const asBuilt = (/** @type {string} */ outDir) =>
  noteFor(resolve(outDir))?.contents === contentsOf(resolve(outDir));

/** What differs between the still image's inputs when a build was made and now, in words. */
function stillChanges(/** @type {any} */ built, /** @type {ReturnType<typeof stillFingerprint>} */ now) {
  const files = [...new Set([...Object.keys(built.files ?? {}), ...Object.keys(now.files)])];
  const changes = [
    ...files.filter((file) => built.files?.[file] !== now.files[file]),
    ...(built.stillRule === now.stillRule ? [] : ['the .scene-still rule in src/styles/global.css']),
    .../** @type {const} */ (['astro', 'sharp'])
      .filter((name) => built.encoder?.[name] !== now.encoder[name])
      .map((name) => `${name} (built with ${built.encoder?.[name]}, now ${now.encoder[name]})`),
    ...(built.blur === now.blur ? [] : [`the glass blur (built with ${built.blur}, now ${now.blur})`]),
  ];
  // A part of the fingerprint added later and not named above still counts.
  if (!changes.length && !isDeepStrictEqual(built, now)) changes.push("the still image's fingerprint");
  return changes;
}

/**
 * Astro integration: notes what each build's still image was built from, for measureStill. It must come last in
 * astro.config.mjs, since Astro runs integrations in order: a build that fails earlier (the CV PDF) leaves no note.
 * - At the start of a build: empties Astro's image cache when another Astro or sharp version filled it (Astro reuses
 *   the files it encoded by source file and settings only, so the build would serve the old versions' files under the
 *   new versions' names), removes the build folder's note, and takes the still image's fingerprint.
 * - When the build has finished: notes that fingerprint for the build folder, with what the folder holds.
 * @returns {import('astro').AstroIntegration}
 */
export function stillBuild() {
  let cacheDir = ASTRO_CACHE;
  let outDir = join(repo, 'dist');
  /** @type {ReturnType<typeof stillFingerprint> | undefined} */
  let inputs;
  return {
    name: 'scene-still-build',
    hooks: {
      'astro:config:done': ({ config }) => {
        cacheDir = fileURLToPath(config.cacheDir);
        outDir = fileURLToPath(config.outDir);
      },
      'astro:build:start': () => {
        const encoder = encoderVersions();
        const file = join(cacheDir, 'scene-still', 'encoder.json');
        /** @type {any} */
        let filledBy;
        try {
          filledBy = JSON.parse(readFileSync(file, 'utf8'));
        } catch {
          // No note yet, or one that can't be read: the cache counts as filled by other versions and is cleared below.
        }
        if (filledBy?.astro !== encoder.astro || filledBy?.sharp !== encoder.sharp) {
          rmSync(join(cacheDir, 'assets'), { recursive: true, force: true });
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, JSON.stringify(encoder) + '\n');
        }
        rmSync(buildRecord(outDir, cacheDir), { force: true });
        // A fingerprint that can't be taken doesn't fail the site's build: there is no note, and measuring stops on
        // the error itself.
        try {
          inputs = stillFingerprint();
        } catch {
          inputs = undefined;
        }
      },
      'astro:build:done': () => {
        if (inputs) noteBuild(outDir, inputs, cacheDir);
      },
    },
  };
}

/** The head model (src/assets/personal/head.glb, as src/scene/head-url.ts finds it) and its fingerprint, or null. */
export function headModel() {
  const file = join(repo, 'src/assets/personal/head.glb');
  return existsSync(file) ? { file: 'src/assets/personal/head.glb', sha256: sha256(readFileSync(file)) } : null;
}

/** What the live scene's colours depend on: the scene's code, the map file, the three.js version, the CSS that places
 *  the canvas, the glass blur, the head model and what is measured. */
export function liveFingerprint() {
  const css = readFileSync(join(repo, 'src/styles/global.css'), 'utf8');
  const rule = css.match(/\n\.scene-canvas \{[^}]*\}/)?.[0];
  if (!rule) throw new Error('no .scene-canvas rule in src/styles/global.css');
  const files = [
    ...readdirSync(join(repo, 'src/scene'))
      .sort()
      .map((name) => `src/scene/${name}`),
    'public/map/vasastan.json',
  ];
  return {
    files: Object.fromEntries(files.map((file) => [file, sha256(readFileSync(join(repo, file)))])),
    canvasRule: sha256(rule),
    three: version('three'),
    blur: glassBlur(),
    head: headModel(),
    measured: { sizes: LIVE_SIZES, looks: LIVE_LOOKS, positions: SCROLL_POSITIONS, clock: LIVE_CLOCK },
  };
}

/** Every distinct colour in a screenshot, as cells 8 levels wide per channel, each named by its darker corner. */
async function coloursIn(/** @type {import('@playwright/test').Page} */ page, /** @type {Buffer} */ shot) {
  const cells = await page.evaluate(
    async (dataUrl) => {
      const picture = new Image();
      picture.src = dataUrl;
      await picture.decode();
      const canvas = document.createElement('canvas');
      canvas.width = picture.width;
      canvas.height = picture.height;
      const context2d = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
      context2d.drawImage(picture, 0, 0);
      const { data } = context2d.getImageData(0, 0, canvas.width, canvas.height);
      const found = new Set();
      for (let i = 0; i < data.length; i += 4)
        found.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3));
      return [...found];
    },
    `data:image/png;base64,${shot.toString('base64')}`,
  );
  return cells.map(
    (cell) =>
      '#' +
      [cell >> 10, (cell >> 5) & 31, cell & 31].map((level) => (level * 8).toString(16).padStart(2, '0')).join(''),
  );
}

// Requests to this made-up origin are answered from the build folder; everything else is blocked.
const ORIGIN = 'http://colours.localhost';

/**
 * Measures the still image's colours from the built site in `distDir`. Stops when it wasn't built from the inputs in
 * `source` (the repo).
 * @param {string} distDir
 * @returns {Promise<Record<string, Record<string, string[]>>>} theme → window size → colours
 */
export async function measureStill(
  distDir,
  { executablePath = process.env.CHROME_PATH || undefined, source = repo } = {},
) {
  const root = resolve(distDir);
  await access(join(root, MEASURED_PAGE, 'index.html'));
  // The fingerprint is taken from the source, so the build must have been made from the same inputs.
  const now = stillFingerprint(source);
  const note = noteFor(root);
  if (!note?.inputs)
    throw new Error(`${root} has no note of what its still image was built from: run \`npm run build\` first`);
  const changes = stillChanges(note.inputs, now);
  if (changes.length)
    throw new Error(
      `${root} was built from other inputs than the source has (${changes.join(', ')}): run \`npm run build\` first`,
    );
  // Files that changed after the build (another build that leaves no note, or files copied in) aren't what it noted.
  if (note.contents !== contentsOf(root))
    throw new Error(
      `${root} isn't the build its note describes (its files changed after that build): run \`npm run build\` first`,
    );
  const blur = glassBlur(source);
  const browser = await chromium.launch({ executablePath });
  /** @type {Record<string, Record<string, string[]>>} */
  const colours = {};
  try {
    for (const theme of THEMES) {
      colours[theme] = {};
      for (const size of STILL_SIZES) {
        const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, colorScheme: theme });
        const page = await context.newPage();
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== ORIGIN) return route.abort();
          let file = resolve(root, `.${decodeURIComponent(url.pathname)}`);
          if (file !== root && !file.startsWith(root + sep)) return route.abort();
          if (url.pathname.endsWith('/')) file = join(file, 'index.html');
          try {
            return route.fulfill({ body: await readFile(file), contentType: contentType(file) });
          } catch {
            return route.fulfill({ status: 404, body: '' });
          }
        });
        const image = page.waitForResponse(
          (response) => /\/_astro\/[^/]+\.(avif|webp)$/.test(response.url()) && response.ok(),
        );
        await page.goto(`${ORIGIN}/${MEASURED_PAGE}/`, { waitUntil: 'load' });
        const file = (await image).url().split('/').pop();
        // Only the still image, under a layer blurred like the glass (the same `--blur` the glass uses).
        await page.addStyleTag({
          content: `body > :not(.scene-still, #measure) { visibility: hidden !important; }
            #measure { position: fixed; inset: 0; backdrop-filter: var(--blur); -webkit-backdrop-filter: var(--blur); }`,
        });
        const layer = await page.evaluate(() => {
          const measure = Object.assign(document.createElement('div'), { id: 'measure' });
          document.body.append(measure);
          const style = getComputedStyle(measure);
          return {
            visibility: style.visibility,
            filter: style.backdropFilter,
            blur: getComputedStyle(document.body).getPropertyValue('--blur').trim(),
          };
        });
        // The fingerprint names the blur in global.css, so a build made before it changed must not be measured.
        if (layer.blur !== blur)
          throw new Error(
            `${root} has the glass blur ${layer.blur || '(none)'}, but src/styles/global.css has ${blur}: run \`npm run build\` first`,
          );
        if (layer.visibility !== 'visible' || layer.filter !== layer.blur)
          throw new Error(`the blur layer isn't working: ${JSON.stringify(layer)}`);
        await page.waitForTimeout(500);
        const shot = await page.screenshot({ type: 'png' });
        const cells = await coloursIn(page, shot);
        await context.close();
        // A page background with no image would give a handful of colours; the image gives hundreds.
        if (cells.length < 20)
          throw new Error(
            `${theme} ${sizeKey(size)}: only ${cells.length} colours; did the still image (${file}) load?`,
          );
        colours[theme][sizeKey(size)] = cells.sort();
        console.log(`  ${theme} ${sizeKey(size)}: ${cells.length} colours from ${file}`);
      }
    }
  } finally {
    await browser.close();
  }
  return colours;
}

// The live scene's page: the canvas fixed in the window as on About, a page tall enough to scroll, and the blur layer.
const LIVE_PAGE = (/** @type {string} */ blur) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>colours</title>
<style>html, body { margin: 0; } body { height: 1000vh; }
canvas { position: fixed; top: 0; left: 0; width: 100%; height: 100vh; }
#measure { position: fixed; inset: 0; backdrop-filter: ${blur}; -webkit-backdrop-filter: ${blur}; }</style>
</head><body><canvas></canvas><div id="measure"></div><script type="module" src="/main.js"></script></body></html>`;

// Starts the scene with the settings in the address, with the camera going straight to the scroll position.
// With the head model, as on About: it arrives once the scroll reaches the room (ROOM_AT). Notes the time of the first
// frame with the whole city, where the scene's clock starts.
const LIVE_MAIN = `import { startScene } from '@scene/engine.ts';
import { ROOM_AT } from '@scene/face.ts';
import { HEAD_URL } from '@scene/head-url.ts';
const q = new URLSearchParams(location.search);
const headUrl = HEAD_URL && new URL(HEAD_URL, location.href).href;
const state = { ready: false, firstAt: 0, frames: 0, progress: -1, head: false, hasHead: !!HEAD_URL, headUrl, roomAt: ROOM_AT, error: null };
window.__scene = state;
startScene({
  canvas: document.querySelector('canvas'),
  mapUrl: '/map/vasastan.json',
  headUrl: HEAD_URL,
  detail: q.get('detail'),
  light: q.get('light') === '1',
  date: new Date(q.get('date')),
  scrollEase: 1,
  onFirstFrame() { state.ready = true; state.firstAt = performance.now(); },
  onFrame(frame) { state.frames++; state.progress = frame.progress; state.head = frame.head; },
  onError(error) { state.error = String(error); },
});`;

/**
 * Measures the live scene's colours from its source code: by default everything the fixture holds; the tests measure a
 * part of it (some themes, sizes and looks, fewer scroll positions).
 * @param {{ executablePath?: string, themes?: readonly (typeof THEMES)[number][], sizes?: readonly (typeof LIVE_SIZES)[number][], looks?: readonly (typeof LIVE_LOOKS)[number][], positions?: number }} [options]
 * @returns {Promise<Record<string, Record<string, string[]>>>} theme → window width → colours
 */
export async function measureLive({
  executablePath = process.env.CHROME_PATH || undefined,
  themes = THEMES,
  sizes = LIVE_SIZES,
  looks = LIVE_LOOKS,
  positions = SCROLL_POSITIONS,
} = {}) {
  const { createServer } = await import('vite');
  const glassBlurValue = glassBlur();
  const work = mkdtempSync(join(tmpdir(), 'scene-colours-'));
  writeFileSync(join(work, 'index.html'), LIVE_PAGE(glassBlurValue));
  writeFileSync(join(work, 'main.js'), LIVE_MAIN);
  const server = await createServer({
    root: work,
    publicDir: join(repo, 'public'),
    logLevel: 'error',
    resolve: { alias: { '@scene': join(repo, 'src', 'scene') } },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [work, repo] } },
  });
  /** @type {import('@playwright/test').Browser | undefined} */
  let browser;
  /** @type {Record<string, Record<string, string[]>>} */
  const colours = {};
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('no address for the page server');
    // The browser tests' flag: some Chrome versions refuse software WebGL without it (SPEC: "The 3D background").
    browser = await chromium.launch({ executablePath, args: ['--enable-unsafe-swiftshader'] });
    for (const theme of themes) {
      colours[theme] = {};
      for (const size of sizes) {
        const found = new Set();
        for (const look of looks) {
          const context = await browser.newContext({
            viewport: { width: size.width, height: size.height },
            deviceScaleFactor: 1,
          });
          const page = await context.newPage();
          const errors = /** @type {string[]} */ ([]);
          page.on('pageerror', (error) => errors.push(error.message));
          const query = new URLSearchParams({
            detail: size.detail,
            light: theme === 'light' ? '1' : '0',
            date: look.date,
          });
          const where = `${theme} ${look.name} ${size.width} px`;
          // The page's clock (Playwright's fake one) stands still from the start and moves only when the script moves it,
          // so nothing on the screen depends on how fast this machine draws. Its date doesn't matter: the look's date is
          // in the address.
          await page.clock.install({ time: 0 });
          await page.clock.pauseAt(1000);
          await page.goto(`http://127.0.0.1:${address.port}/?${query}`);
          // While the scene sets up, the clock moves a screen refresh (16 ms) at a time until the first frame with the whole
          // city. The background thread that builds the city runs on real time meanwhile, so the number of steps varies;
          // that doesn't matter, since the scene's clock starts at that frame.
          const setupBy = Date.now() + 300_000;
          for (;;) {
            await page.clock.runFor(16);
            const state = await page.evaluate(() => {
              const { ready, error } = /** @type {any} */ (window).__scene;
              return { ready, error };
            });
            if (state.error) throw new Error(`${where}: ${state.error}`);
            if (state.ready) break;
            if (Date.now() > setupBy) throw new Error(`${where}: no first frame with the whole city after 5 minutes`);
          }
          // Where the scene's clock starts, and the drawing size it chose, which must not change.
          const start = await page.evaluate(() => ({
            firstAt: /** @type {number} */ (/** @type {any} */ (window).__scene.firstAt),
            width: /** @type {HTMLCanvasElement} */ (document.querySelector('canvas')).width,
          }));
          const layer = await page.evaluate(
            () => getComputedStyle(/** @type {Element} */ (document.querySelector('#measure'))).backdropFilter,
          );
          if (layer !== glassBlurValue) throw new Error(`${where}: the blur layer isn't working (${layer})`);
          let cells = 0;
          for (let step = 0; step < positions; step++) {
            const target = step / (positions - 1);
            const at = `${where} at scroll ${target.toFixed(2)}`;
            const before = await page.evaluate(() => ({ .../** @type {any} */ (window).__scene }));
            // The first scroll into the room asks for the head model. It downloads and is read while the clock stands
            // still, so it's on the figure in the frames drawn here.
            const headAsked =
              before.hasHead && target >= before.roomAt && !before.head
                ? page.waitForResponse((response) => response.url() === before.headUrl)
                : undefined;
            await page.evaluate(
              (target) =>
                new Promise((resolve) => {
                  const y = target * (document.documentElement.scrollHeight - window.innerHeight);
                  if (window.scrollY === y) return resolve(undefined);
                  window.addEventListener('scroll', () => resolve(undefined), { once: true });
                  window.scrollTo(0, y);
                }),
              target,
            );
            if (headAsked) {
              await (await headAsked).finished();
              // The scene reads the model once its download has ended: a few of the page's own turns (not the clock's)
              // give it the time.
              for (let turn = 0; turn < 5; turn++)
                await page.evaluate(
                  () =>
                    new Promise((resolve) => {
                      const channel = new MessageChannel();
                      channel.port1.onmessage = () => resolve(undefined);
                      channel.port2.postMessage(null);
                    }),
                );
            }
            // The frames at this position, each at its time on the scene's clock: the clock jumps there and the scene draws
            // one frame. The first moves the camera to the position.
            for (let frame = 1; frame <= LIVE_CLOCK.framesPerPosition; frame++) {
              const time = start.firstAt + (step * LIVE_CLOCK.framesPerPosition + frame) * LIVE_CLOCK.frameGapMs;
              const now = await page.evaluate(() => performance.now());
              if (!(time > now)) throw new Error(`${at}: the clock is past ${time} ms (${now} ms)`);
              await page.clock.fastForward(time - now);
            }
            const after = await page.evaluate(() => ({
              .../** @type {any} */ (window).__scene,
              width: /** @type {HTMLCanvasElement} */ (document.querySelector('canvas')).width,
            }));
            if (after.error) throw new Error(`${at}: ${after.error}`);
            if (after.frames !== before.frames + LIVE_CLOCK.framesPerPosition)
              throw new Error(
                `${at}: ${after.frames - before.frames} frames drawn, not ${LIVE_CLOCK.framesPerPosition}`,
              );
            if (Math.abs(after.progress - target) >= 1e-6) throw new Error(`${at}: the camera is at ${after.progress}`);
            if (after.hasHead && target >= after.roomAt && !after.head)
              throw new Error(`${at}: the head model isn't on the figure`);
            if (after.width !== start.width)
              throw new Error(
                `${at}: the scene changed its drawing size (from ${start.width} to ${after.width} pixels wide)`,
              );
            const shot = await page.screenshot({ type: 'png' });
            // The clock stood still, so the screenshot shows the last frame drawn.
            if ((await page.evaluate(() => /** @type {any} */ (window).__scene.frames)) !== after.frames)
              throw new Error(`${at}: a frame was drawn during the screenshot`);
            const list = await coloursIn(page, shot);
            cells += list.length;
            for (const colour of list) found.add(colour);
          }
          const state = await page.evaluate(() => /** @type {any} */ (window).__scene);
          await context.close();
          if (state.error || errors.length) throw new Error(`${where}: ${state.error ?? errors.join('; ')}`);
          // A blank canvas would give one colour per frame; the scene gives hundreds.
          if (cells < 20 * positions)
            throw new Error(`${where}: only ${cells} colours over ${positions} frames; did the scene draw?`);
          console.log(`  ${where}: ${found.size} colours so far`);
        }
        colours[theme][String(size.width)] = [...found].sort();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
    rmSync(work, { recursive: true, force: true });
  }
  return colours;
}

function contentType(/** @type {string} */ file) {
  const types = {
    '.html': 'text/html',
    '.avif': 'image/avif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
  };
  return Object.entries(types).find(([extension]) => file.endsWith(extension))?.[1] ?? 'application/octet-stream';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log("Measuring the still image's colours from dist/ (run `npm run build` first)");
  const still = await measureStill(join(repo, 'dist'));
  // Taken now, from the build just measured: a build or an edit during the live scene's minutes mustn't change it.
  const stillPrint = stillColoursFingerprint(join(repo, 'dist'));
  console.log("Measuring the live scene's colours from src/scene/ (several minutes on the software renderer)");
  const live = await measureLive();
  const fixture = {
    about:
      "AC-38: every distinct colour behind the glass, filtered like the glass (blur and colour boost), in each theme's mode: of the still image by window size, and of the live scene by window width (its four seasons and Christmas at 10 scroll positions, shown 10, 20 … 100 seconds into the scene). Each is the darker corner of its cell, 8 levels wide per channel; the test takes the worse of both corners. Made by `npm run scene:colours`; the fingerprints name what the colours depend on.",
    still: { fingerprint: stillPrint, colours: still },
    live: { fingerprint: liveFingerprint(), colours: live },
  };
  // One line per list of colours, so a new measurement shows as a short diff.
  const text = JSON.stringify(
    fixture,
    (_key, value) => (Array.isArray(value) ? `@@${JSON.stringify(value)}` : value),
    2,
  ).replace(/"@@(\[.*?\])"/g, (_, list) => list.replace(/\\"/g, '"'));
  writeFileSync(join(repo, FIXTURE), text + '\n');
  console.log(`Wrote ${FIXTURE}`);
}
