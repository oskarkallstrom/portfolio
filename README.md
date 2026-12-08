# portfolio

A personal portfolio website, built with Astro as a static site. Version 1 has an About page and a CV page with a downloadable PDF, in a light and a dark theme. See [SPEC.md](SPEC.md) for scope and acceptance criteria, and [CLAUDE.md](CLAUDE.md) for the rules Claude Code follows in this repo.

## Run it on your computer

You need Node 22 (the version is in `.nvmrc`).

```bash
npm ci
npx playwright install chromium
npm run dev
```

`npm run dev` serves the site at http://localhost:4321 and reloads as you edit. The Playwright browser is needed for the tests and for the CV PDF, which every build makes.

## Edit the content

All text lives in two files:

- `src/content/profile.md`: name, headline, summary, tagline, three principles, an optional portrait, contact links and the About page bio.
- `src/content/cv.md`: experience, education, certifications, skills and languages. The CV page, the CV PDF and the role list on the About page are all built from it.

Each file starts with comments that explain the fields. Replace every `[PLACEHOLDER]` before publishing; `npm run check:content` lists any that are left and fails until none are. A field that breaks a rule (for example two principles instead of three) stops the build with a message that names the field.

### Your photo

The portrait stays hidden until you add one. Photos and other images of you go only in `src/assets/personal/`, and each one must be listed in `src/assets/personal/approved.json` with its fingerprint:

1. Remove the photo's metadata (EXIF, GPS and the like) and make it at most 1600 px on its long side.
2. Put it in `src/assets/personal/` and run `node scripts/personal-images.mjs src/assets/personal/<file>`. It prints the file's SHA-256 fingerprint and any problem it finds.
3. Add `{ "file": "<file>", "sha256": "<fingerprint>", "approved": "YYYY-MM-DD" }` to `files` in `approved.json`.
4. In `profile.md`, set `portrait.image` to `../assets/personal/<file>` and write `portrait.alt`.

`npm test` fails if a file there is unlisted, changed since you approved it, too large or still carries metadata.

## The 3D background

The About page draws a live 3D scene of Vasastan behind the content; every other page, and every visitor the live scene doesn't reach, gets a still image of its opening view. The scene's code is in `src/scene/`, and the map it draws from is `public/map/vasastan.json`.

- When it runs: after the page has finished loading, a small script in the page (`src/components/SceneLoader.astro`) checks the device and only then downloads the scene. It needs WebGL 2 on a graphics card: a "major performance caveat" or a software renderer by name (SwiftShader, llvmpipe, Microsoft Basic Render Driver) means no live scene. So do reduced motion and Save-Data. If anything fails along the way (WebGL, a download, the browser taking the graphics back), the still image stays.
- `?scene=force`: add it to About's address (`/?scene=force`) to skip the graphics-card check, for example in a browser without one. It never overrides reduced motion, Save-Data or missing WebGL 2. The browser tests and Lighthouse use it, because their browser draws on the processor.
- Detail: phones and small or low-memory devices get the low setting (fewer trees and people, no shadows, a lower pixel ratio); see "Detail settings" in SPEC.md.
- Pause: the round button next to the theme switch stops and restarts the drawing. It shows only while the live scene runs.
- Performance with a graphics card (AC-13, AC-39, by hand): open the pull request's preview address (from the deploy workflow, once it exists: see "Hosting and domain" in SPEC.md's open questions) with `/?scene=force` in a Chrome incognito window on a computer with a graphics card, open the developer tools, choose Lighthouse, Mobile, Performance, and analyze the page load. Performance must be at least 90 and Total Blocking Time at most 200 ms, and "User Timing marks and measures" under Diagnostics must list `scene-first-frame` (proof the scene drew). Report the numbers in the pull request.
- Budget: the scene's files (three.js with the scene code, the background thread and the map file) may add up to 350 KB compressed; `npm test` checks it ("scene stays within its size budget").
- After a change to the scene: run `npm run scene:still` for new still images, then `npm run build` and `npm run scene:colours` to measure the colours again, and commit the results. `npm test` fails ("scene colours are up to date") until the colours match the scene.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local preview while editing |
| `npm run build` | Builds the site into `dist/`, including `dist/cv.pdf` |
| `npm run check` | Type check |
| `npm test` | Builds, then runs the browser tests (pages, links, accessibility, layout, themes, privacy, PDF, the still image, the map credit, the live scene and contrast over both) |
| `npm run test:analytics` | Builds with a test analytics token into `build/analytics/` and checks the beacon |
| `npm run test:perf` | Builds, then runs Lighthouse on every page and on About with the scene forced on (each score must be at least 90; the forced runs' performance score and Total Blocking Time are only warnings, because this browser has no graphics card), then checks that each forced run really drew the scene (`scripts/lighthouse-scene-ran.mjs`) |
| `npm run check:content` | Release check: fails while any `[PLACEHOLDER]` text is left |
| `npm run scene:still` | Renders the scene's still images (day and night, three shapes) into `src/assets/scene/` from the engine's first full frame. Run by hand after a change to the scene, then the next command |
| `npm run scene:colours` | After `npm run build`: measures the colours behind the glass, of the still image and of the live scene (four seasons and Christmas, 10 scroll positions, 360 and 1280 px), and writes `tests/fixtures/scene-colours.json` for the contrast test. Takes several minutes. Run it when the test "scene colours are up to date" fails |
| `node scripts/personal-images.mjs <file>` | Prints a personal image's fingerprint, size and any metadata; `--check` checks the whole folder |
| `python3 -I tools/vasastan-map/process.py <raw folder> <out.json>` | Rebuilds the map file `public/map/vasastan.json` from a new OpenStreetMap download. Run by hand only, never in the build or CI; see [tools/vasastan-map/README.md](tools/vasastan-map/README.md) |
| `node scripts/design-text.mjs <canvas.html> <classification.json>` | Remakes `tests/fixtures/design-text.json`, the fingerprints of the design's stand-in text. Both inputs stay outside the repo |

GitHub Actions runs the type check, build, browser tests and Lighthouse on every pull request (`.github/workflows/ci.yml`).

## Secrets and settings

Names only. Values never go in this file, the code or the repo.

| Name | Kind | What it is for | Where it is set |
| --- | --- | --- | --- |
| `PUBLIC_SITE_URL` | Public setting | The site's final address, used for canonical links | Hosting platform's build settings; `.env.local` on your own computer |
| `PUBLIC_CF_ANALYTICS_TOKEN` | Public setting | Cloudflare Web Analytics site token. Visible in the page by design. Leave unset to turn stats off | Hosting platform's build settings only |
| `CHROME_PATH` | Optional local setting | Path to a Chrome or Chromium binary for the tests, the PDF step, Lighthouse and the map tool's `plot.js`, when Playwright can't install its own browser | Your shell environment; unset in CI |

There are no secrets in version 1. If one is added later, it goes in this table by name, and its value goes in the platform's secret store.
