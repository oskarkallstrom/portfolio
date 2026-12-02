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

- `src/content/profile.md`: name, headline, contact links and the About page bio.
- `src/content/cv.md`: experience, education, certifications and skills. The CV page, the CV PDF and the role list on the About page are all built from it.

Each file starts with comments that explain the fields. Replace every `[PLACEHOLDER]` before publishing; `npm run check:content` lists any that are left and fails until none are.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local preview while editing |
| `npm run build` | Builds the site into `dist/`, including `dist/cv.pdf` |
| `npm run check` | Type check |
| `npm test` | Builds, then runs the browser tests (pages, links, accessibility, layout, themes, privacy, PDF) |
| `npm run test:analytics` | Builds with a test analytics token into `build/analytics/` and checks the beacon |
| `npm run test:perf` | Builds, then runs Lighthouse on every page (each score must be at least 90) |
| `npm run check:content` | Release check: fails while any `[PLACEHOLDER]` text is left |

GitHub Actions runs the type check, build, browser tests and Lighthouse on every pull request (`.github/workflows/ci.yml`).

## Secrets and settings

Names only. Values never go in this file, the code or the repo.

| Name | Kind | What it is for | Where it is set |
| --- | --- | --- | --- |
| `PUBLIC_SITE_URL` | Public setting | The site's final address, used for canonical links | Hosting platform's build settings; `.env.local` on your own computer |
| `PUBLIC_CF_ANALYTICS_TOKEN` | Public setting | Cloudflare Web Analytics site token. Visible in the page by design. Leave unset to turn stats off | Hosting platform's build settings only |
| `CHROME_PATH` | Optional local setting | Path to a Chrome or Chromium binary for the tests, the PDF step and Lighthouse, when Playwright can't install its own browser | Your shell environment; unset in CI |

There are no secrets in version 1. If one is added later, it goes in this table by name, and its value goes in the platform's secret store.
