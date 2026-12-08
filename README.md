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

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local preview while editing |
| `npm run build` | Builds the site into `dist/`, including `dist/cv.pdf` |
| `npm run check` | Type check |
| `npm test` | Builds, then runs the browser tests (pages, links, accessibility, layout, themes, privacy, PDF, the still image, the map credit and contrast over the still image) |
| `npm run test:analytics` | Builds with a test analytics token into `build/analytics/` and checks the beacon |
| `npm run test:perf` | Builds, then runs Lighthouse on every page (each score must be at least 90) |
| `npm run check:content` | Release check: fails while any `[PLACEHOLDER]` text is left |
| `npm run scene:still` | Renders the scene's still images (day and night, three shapes) into `src/assets/scene/` from the engine's first full frame. Run by hand after a change to the scene, then the next command |
| `npm run scene:colours` | After `npm run build`: measures the still image's colours for the contrast test and writes `tests/fixtures/scene-colours.json`. Run it when the test "scene colours are up to date" fails |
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
