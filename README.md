# portfolio

A personal portfolio website, built with Astro as a static site. Version 1 has an About page and a CV page with a downloadable PDF, in a light and a dark theme. See [SPEC.md](SPEC.md) for scope and acceptance criteria, [DECISIONS.md](DECISIONS.md) for the decision log, [PLAN.md](PLAN.md) for the delivery plan, [docs/](docs/) for design detail, [CLAUDE.md](CLAUDE.md) for the rules Claude Code follows in this repo, and [REVIEW.md](REVIEW.md) for the rules its code review follows. Two Claude Code hooks in `.claude/hooks/`: one installs the packages when a cloud session starts; the other runs `npm run lint`, `npm run format:check` and `npm run typecheck` each time Claude tries to finish, on `main` and `claude/*` branches, in any session where the packages are installed.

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

- `src/content/profile.md`: name, headline, summary, three key skills, an optional portrait, contact links and the About page bio.
- `src/content/cv.md`: experience (each role with an optional intro line and its bullets, plain or grouped under area names), education, certifications, skills and languages. The CV page, the CV PDF and the role list on the About page are all built from it.

Each file starts with comments that explain the fields. Replace every `[PLACEHOLDER]` before publishing; `npm run check:content` lists any that are left and fails until none are. A field that breaks a rule (for example two key skills instead of three) stops the build with a message that names the field.

### Your photo

Your portrait is `src/assets/personal/portrait.jpg` (added 2026-12-10). Set `portrait.image` to `""` in `profile.md` to hide it. On a wide screen the photo is scaled to fill its card and cut at the sides, so a replacement works best upright (about 4:5) with the face near the middle.

To use another photo: photos and other images of you go only in `src/assets/personal/`, and each one must be listed in `src/assets/personal/approved.json` with its fingerprint:

1. Remove the photo's metadata (EXIF, GPS and the like) and make it at most 1600 px on its long side.
2. Put it in `src/assets/personal/` and run `node scripts/personal-images.mjs src/assets/personal/<file>`. It prints the file's SHA-256 fingerprint and any problem it finds.
3. Add `{ "file": "<file>", "sha256": "<fingerprint>", "approved": "YYYY-MM-DD" }` to `files` in `approved.json`, then run `npm run format`. It spreads the entry over several lines, like the ones already there: on one line it is too long for Prettier's layout, and CI's layout check fails.
4. In `profile.md`, set `portrait.image` to `../assets/personal/<file>` and write `portrait.alt`.

`npm test` fails if a file there is unlisted, changed since you approved it, too large or still carries metadata.

## The 3D background

The About page draws a live 3D scene of Vasastan behind the content; every other page, and every visitor the live scene doesn't reach, gets a still image of its opening view. The scene's code is in `src/scene/`, and the map it draws from is `public/map/vasastan.json`.

- When it runs: after the page has finished loading, a small script in the page (`src/components/SceneLoader.astro`) checks the device and only then downloads the scene. It needs WebGL 2 on a graphics card: a "major performance caveat" or a software renderer by name (SwiftShader, llvmpipe, Microsoft Basic Render Driver) means no live scene. So do reduced motion and Save-Data. If anything fails along the way (WebGL, a download, the browser taking the graphics back), the still image stays.
- `?scene=force`: add it to About's address (`/?scene=force`) to skip the graphics-card check, for example in a browser without one. It never overrides reduced motion, Save-Data or missing WebGL 2. The browser tests and Lighthouse use it, because their browser draws on the processor.
- Detail: phones and small or low-memory devices get the low setting (fewer trees and people, no shadows, a lower pixel ratio); see "Detail settings" in [docs/design.md](docs/design.md).
- Pause: the round button next to the theme switch stops and restarts the drawing. It shows only while the live scene runs.
- Performance with a graphics card (AC-13, AC-39, by hand): open the pull request's preview address (`https://pr-<number>-portfolio.oskarkallstrom.workers.dev`, see Deploys below) with `/?scene=force` in a Chrome incognito window on a computer with a graphics card, open the developer tools, choose Lighthouse, Mobile, Performance, and analyze the page load. Keep the pointer off the page while it runs: a run where the pointer moved over the page doesn't count for Total Blocking Time (AC-39). Performance must be at least 90 and Total Blocking Time at most 200 ms, and "User Timing marks and measures" under Diagnostics must list `scene-first-frame` (proof the scene drew). Report the numbers in the pull request. If a number falls short, also save the report with "Save as JSON" in the Lighthouse panel's ⋮ menu and share the file: it lists the long tasks and the computer's CPU speed, which the numbers alone don't show.
- Budget: the scene's files (three.js with the scene code, the background thread and the map file) may add up to 350 KB compressed; `npm test` checks it ("scene stays within its size budget").
- After a change to the scene: run `npm run format` first, then `npm run scene:still` for new still images, then `npm run build` and `npm run scene:colours` to measure the colours again, and commit the results. Format first because the colours' file holds a fingerprint of each scene file byte for byte: a new layout after measuring means measuring again. `npm test` fails ("scene colours are up to date") until the colours match the scene. An Astro or sharp update needs no new measurement unless it builds the still image's files, or the CSS that places them, differently. Measure in a Claude cloud session, whose builds match CI's byte for byte. Measuring the same source again gives the same file (the live scene is measured on a fake clock, at fixed times), so the file's diff shows only what the change did.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local preview while editing |
| `npm run build` | Builds the site into `dist/`, including `dist/cv.pdf` |
| `npm run check` | Type check. `npm run typecheck` is the same command under a second name |
| `npm run lint` | ESLint: looks for likely mistakes in the code (a name that doesn't exist, a variable nobody reads). Its rules, and the findings left as they are, are in `eslint.config.mjs` |
| `npm run format` | Prettier: rewrites the files in one layout (line breaks, quotes, spacing). Settings in `.prettierrc.json`; the files it leaves alone are in `.prettierignore` |
| `npm run format:check` | Lists the files that aren't in Prettier's layout, without changing them |
| `npm test` | Builds, then runs the browser tests (pages, links, accessibility, layout, themes, privacy, PDF, the still image, the map credit, the live scene and contrast over both). The tests of the scene's frame rate and longest tasks (tagged `@timing`) run last, one at a time, so no other test takes the processor they measure. A run of any other test file runs these three after it too; add `--no-deps` to leave them out |
| `npm run test:perf` | Builds, then runs Lighthouse on every page and on About with the scene forced on (each score must be at least 90; the forced runs' performance score and Total Blocking Time are only warnings, because this browser has no graphics card), then checks that each forced run really drew the scene (`scripts/lighthouse-scene-ran.mjs`) |
| `npm run check:content` | Release check: fails while any `[PLACEHOLDER]` text is left |
| `npm run scene:still` | Renders the scene's still images (day and night, three shapes) into `src/assets/scene/` from the engine's first full frame. Run by hand after a change to the scene, then the next command |
| `npm run scene:colours` | After `npm run build`: measures the colours behind the glass, of the still image and of the live scene (four seasons and Christmas, 10 scroll positions, 360 and 1280 px), and writes `tests/fixtures/scene-colours.json` for the contrast test. Stops with "run `npm run build` first" when dist/ was built from other still-image inputs than the source has. Takes about 5 minutes in a cloud session; measuring the same source again gives the same file. Run it when the test "scene colours are up to date" fails |
| `node scripts/personal-images.mjs <file>` | Prints a personal image's fingerprint, size and any metadata; `--check` checks the whole folder |
| `python3 -I tools/vasastan-map/process.py <raw folder> <out.json>` | Rebuilds the map file `public/map/vasastan.json` from a new OpenStreetMap download. Run by hand only, never in the build or CI; see [tools/vasastan-map/README.md](tools/vasastan-map/README.md) |
| `node tools/deploy/check-site.mjs <address> --preview\|--production --dist dist` | Checks a deployed copy of the site from the outside (AC-51). The deploy workflow runs it after each upload |
| `node scripts/design-text.mjs <canvas.html> <classification.json>` | Remakes `tests/fixtures/design-text.json`, the fingerprints of the design's stand-in text. Both inputs stay outside the repo |

GitHub Actions runs the type check, the linter, the layout check (`npm run format:check`), the build, the browser tests and Lighthouse on every pull request (`.github/workflows/ci.yml`). When the layout check fails, run `npm run format` and commit the result. The Lint job also warns, without ever failing, when `SPEC.md` has more words than the limit set in that file (`SPEC_WORD_LIMIT`).

## Deploys

The site is hosted on Cloudflare Workers as static files: the Worker runs no code of its own. GitHub Actions builds the site and uploads it (`.github/workflows/deploy.yml`, with the Worker's settings in `wrangler.jsonc`). The decision log ([DECISIONS.md](DECISIONS.md)) says why it isn't built on Cloudflare.

- Each pull request to `main` from a branch in this repo gets its own preview at `https://pr-<number>-portfolio.oskarkallstrom.workers.dev`. It shows as "View deployment" on the pull request and follows every push. Anyone with the link can open it; search engines are told not to list it. Closing the pull request deletes it.
- Each merge to `main` deploys the real site at https://portfolio.oskarkallstrom.workers.dev.
- After each upload, `tools/deploy/check-site.mjs` checks the address from the outside: that it serves this run's files (pages and PDF byte for byte), the map file, `/cv` to `/cv/`, the 404 page and the search-engine header. A new upload takes a moment to reach Cloudflare's servers, so it repeats the whole check every 10 seconds, for up to 12 rounds, until one round passes completely. A pass shows that the Cloudflare server nearest GitHub's runner has the new copy; others can take a few seconds longer. It asks for pages the way a browser opens them: on a preview, a request for a missing file that isn't a page (a missing image, say) gets a plain "Not found" instead of the 404 page, because `wrangler preview` adds an empty placeholder script that the real site doesn't have.
- Pull requests from forks and by Dependabot get no preview: the deploy jobs skip them, so the token never meets their code.
- Dependabot (`.github/dependabot.yml`) checks the GitHub actions once a month and opens one pull request with every update, each release at least a week old. CI tests it, but the actions only the deploy uses (`upload-artifact`, `download-artifact`) first run in the deploy after the merge. If one breaks, the deploy stops before the upload and the real site stays as it was: revert the merge.
- Dependabot also checks the npm packages named in `package.json` once a month, again only releases at least a week old: `three` and `@types/three` in one pull request, all other minor and patch updates in another, and each major update in its own. TypeScript 7 is skipped for now, since Astro's type check can't run on it ([#38](https://github.com/oskarkallstrom/portfolio/issues/38) says when that changes). With no preview, the first place an update runs for real is the live site after the merge, so before merging, have it reviewed: the release notes, and any new package or install script in `package-lock.json`. If the site breaks, revert the merge. It doesn't cover the packages those pull in, `wrangler` in `tools/deploy/` or Node itself.
- While `npm run check:content` still finds placeholders, every deploy of `main` shows a warning. Don't share the address until it passes.

`wrangler`, Cloudflare's upload tool, lives in `tools/deploy/` with its own lockfile, so the site's `npm ci` doesn't install it. Nobody runs it by hand.

If the Cloudflare token leaks: in Cloudflare, go to My Profile, API Tokens, and roll the token; save the new value as the `CLOUDFLARE_API_TOKEN` repository secret; then re-run the latest Deploy run on `main` (Actions, Deploy, Re-run all jobs).

## Secrets and settings

Names only. Values never go in this file, the code or the repo.

| Name | Kind | What it is for | Where it is set |
| --- | --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | Lets the deploy workflow upload the site to Cloudflare. Permission: Account, Workers Scripts, Edit, on the one account | GitHub repository secret (Settings, Secrets and variables, Actions). Never on your own computer |
| `CLOUDFLARE_ACCOUNT_ID` | Setting, not a secret | Which Cloudflare account the deploy workflow uploads to | GitHub repository variable (same page, Variables tab) |
| `PUBLIC_SITE_URL` | Public setting | The address a build is for, used for canonical links | Set for each build by `.github/workflows/deploy.yml`: the real site's address for `main`, the preview's own address for a pull request. `.env.local` on your own computer |
| Network access | Setting, not a secret | Lets the SessionStart hook install the packages from registry.npmjs.org in a Claude Code cloud session: "Limited", with "Allow package managers" ticked | The Claude cloud environment's network settings |
| `CHROME_PATH` | Optional local setting | Path to a Chrome or Chromium binary for the tests, the PDF step, Lighthouse and the map tool's `plot.js`, when Playwright can't install its own browser | Your shell environment; unset in CI |

The only secret is `CLOUDFLARE_API_TOKEN`, and its value lives only in GitHub's secret store. A new secret goes in this table by name, and its value in the platform's secret store.

## Licence

No licence: copyright © 2026 Oskar Källström, all rights reserved. That covers the code, tests, scripts and tools, the text in `src/content/`, the portrait, the still images and the monogram. GitHub's terms let others view this public repo and fork it on GitHub; they may not otherwise copy, change or reuse it.

Parts made by others keep their own terms: three.js (MIT, its notice kept in the shipped files), the head model (CC BY 4.0, made with Meshy), the map file `public/map/vasastan.json` (ODbL, from OpenStreetMap data) and the shapes of the LinkedIn and GitHub logos (Simple Icons, CC0 1.0; the marks are their owners' trademarks).
