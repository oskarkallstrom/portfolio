# SPEC: Portfolio site, version 1 (About and CV)

## Problem
The owner, a product manager, has no single up-to-date home for their professional profile. The CV lives in separate documents and on LinkedIn, so keeping one current version and sharing a link or PDF takes manual work every time. Later, the owner also wants a place to show the hobby projects they build.

## Users and situation
- Primary: the owner. They keep their profile and CV in one place, edit it in plain text files, and share a link or a PDF when needed.
- Secondary: anyone who gets the link or finds the site through search, such as recruiters or people in their network. They read on a phone or a laptop, usually for under a minute, and want to know who the owner is, what they have done and how to reach them.

## Scope
- In: an About page at `/` with name, short bio, a summary of roles and certifications, contact links (LinkedIn, GitHub, email) and a link to the CV.
- In: a CV page at `/cv/` with experience, education, certifications and skills, plus a "Download PDF" link.
- In: a CV PDF at `/cv.pdf`, generated from the CV page in every build so the two can't drift apart.
- In: a privacy note at `/privacy/` and a custom 404 page.
- In: cookie-free visitor stats (Cloudflare Web Analytics), switched on only when `PUBLIC_CF_ANALYTICS_TOKEN` is set at build time.
- In: a light and a dark theme. The default follows the visitor's device setting; a switch in the header lets the visitor choose, and the choice is remembered in one browser storage entry named `theme`.
- In: content kept in plain text files with `[PLACEHOLDER]` text that the owner replaces, plus a release check that refuses to pass while any placeholder is left.
- In: automated checks (type check, build, browser tests, WCAG 2.2 AA scan, Lighthouse) and a GitHub Actions workflow that runs them on every pull request.

## Non-goals
- Not in this version: a hobby projects section (planned for version 2).
- Not in this version: work case studies, writing or talks sections.
- Not in this version: a contact form, login, database, server functions or any secret.
- Not in this version: a Swedish version of the site.
- Not in this version: choosing hosting, a domain or a deploy pipeline (see Open questions).
- Not in this version: a blog or content management system, comments or a newsletter.
- Not in this version: cookie-based analytics or a cookie consent banner.

## Acceptance criteria
Each criterion is one observable behavior plus the check that returns pass or fail.
| ID | Given / When / Then | Check that proves it | Kind |
| --- | --- | --- | --- |
| AC-1 | Given a clean checkout and Playwright's Chromium installed once (`npx playwright install chromium`, or `CHROME_PATH` set), when `npm ci && npm run build` runs, then it exits 0 and writes `dist/index.html`, `dist/cv/index.html`, `dist/privacy/index.html`, `dist/404.html` and `dist/cv.pdf` | `tests/build-output.spec.ts` › "build writes every required file" | unit |
| AC-2 | Given the source code, when `npm run check` runs, then Astro's type check reports 0 errors | `npm run check` exits 0 (CI job `check`) | unit |
| AC-3 | Given the build output, when it is scanned, then `dist/` contains no JavaScript files, and each page's only script of its own is the inline theme script (the analytics beacon is loaded from Cloudflare, not bundled) | `tests/build-output.spec.ts` › "no JavaScript is bundled" | unit |
| AC-4 | Given a visitor opens `/`, then they see one level-1 heading with the owner's name, a bio paragraph, a link to `/cv/`, and contact links whose addresses start with `https://www.linkedin.com/in/`, `https://github.com/` and `mailto:` | `tests/about.spec.ts` › "about page shows bio, CV link and contact links" | browser |
| AC-5 | Given a visitor opens `/cv/`, then they see sections headed Experience, Education, Certifications and Skills, and a "Download PDF" link to `/cv.pdf` that answers with status 200 and content type `application/pdf` | `tests/cv.spec.ts` › "CV page has all sections and a working PDF link" | browser |
| AC-6 | Given the build, when `dist/cv.pdf` is read, then it is a valid PDF and its text contains the owner's name and every section heading from the CV page | `tests/cv-pdf.spec.ts` › "PDF matches the CV page" | unit |
| AC-7 | Given the CV page in print mode, then the site header, navigation and footer are hidden and the CV content is visible | `tests/cv.spec.ts` › "print view shows only the CV" | browser |
| AC-8 | Given every page, when each internal link is followed, then it answers with status 200, and the header marks the current page with `aria-current="page"` | `tests/links.spec.ts` › "no broken internal links" | browser |
| AC-9 | Given a visitor opens an address that doesn't exist, then the 404 page is shown with a link back to `/` | `tests/not-found.spec.ts` › "unknown address shows 404 page" | browser |
| AC-10 | Given each page (`/`, `/cv/`, `/privacy/`, 404) in the light theme, the dark theme set by the device, and the dark theme chosen with the switch, when axe runs with the WCAG 2.0, 2.1 and 2.2 A and AA rules, then it reports 0 violations | `tests/a11y.spec.ts` › "<page> has no WCAG 2.2 AA violations (<theme> theme)" | browser |
| AC-11 | Given each page, when a keyboard user presses Tab from the top, then the first stop is a "Skip to content" link and every link on the page is reachable | `tests/a11y.spec.ts` › "keyboard reaches every link, skip link first" | browser |
| AC-12 | Given each page at 360 px and 1280 px wide, then the page has no horizontal scroll | `tests/layout.spec.ts` › "no horizontal scroll at 360 and 1280 px" | browser |
| AC-13 | Given each page, when Lighthouse runs in mobile mode, then the performance, accessibility, best practices and SEO scores are each at least 90 | `npm run test:perf` (assertions in `lighthouserc.json`) | browser |
| AC-14 | Given each page, then it has `lang="en"`, a unique `<title>`, a meta description and no `noindex`, and `/robots.txt` allows all crawlers | `tests/seo.spec.ts` › "pages are indexable" | browser |
| AC-15 | Given a build without `PUBLIC_CF_ANALYTICS_TOKEN`, when any page loads, then no request goes to another site, and no cookie or browser storage entry is set (the `theme` entry is written only when the visitor uses the switch, see AC-21) | `tests/privacy.spec.ts` › "no tracking without token" | browser |
| AC-16 | Given a build with `PUBLIC_CF_ANALYTICS_TOKEN=test-token`, when any page loads, then exactly one Cloudflare Web Analytics beacon script with that token is on the page, and no cookie or browser storage entry is set | `npm run test:analytics` › `tests/analytics.spec.ts` › "beacon present, still no cookies" | browser |
| AC-17 | Given any page, then the footer links to `/privacy/`, and that page says what the visitor stats collect, that no cookies are used, how long Cloudflare keeps the records, and what the `theme` entry is | `tests/privacy.spec.ts` › "privacy note is linked and complete" | browser |
| AC-18 | Given a content file that still contains `[PLACEHOLDER]`, when `npm run check:content` runs, then it exits non-zero and lists each file and line; given no placeholders, it exits 0 | `tests/content-check.spec.ts` › "release check catches placeholders" | unit |
| AC-19 | Given a pull request to `main`, when GitHub Actions runs `.github/workflows/ci.yml`, then the jobs for type check, build, browser tests and Lighthouse each report pass or fail on the pull request | Manual: link to the green workflow run on the scaffold pull request | manual |
| AC-20 | Given a visitor who hasn't used the theme switch, when their device is set to light or dark, then every page shows the matching theme and nothing is stored | `tests/theme.spec.ts` › "default theme follows the device setting" | browser |
| AC-21 | Given any page, when the visitor uses the theme switch with a mouse or keyboard, then the theme flips, the switch reports its state (`aria-pressed`), the choice holds after moving to another page and reloading (also over the device setting), and the only browser storage entry is `theme` | `tests/theme.spec.ts` › "switch flips and remembers the theme" | browser |
| AC-22 | Given the dark theme, when the CV page is printed, then it prints in the light theme (dark text on a white background); the PDF is always built in the light theme | `tests/theme.spec.ts` › "print is always light" | browser |
| AC-23 | Given JavaScript is turned off, then every page follows the device setting, the theme switch is hidden, and the CV, PDF and privacy links work | `tests/no-js.spec.ts` › "site works without JavaScript" | browser |

## Edge cases
- A contact field is left empty in the content file -> that link is not shown (never rendered with an empty address), and AC-4 fails until all three are filled in. Check: `tests/contact-links.spec.ts` › "empty contact fields are not shown".
- A very long name, job title or company name -> the text wraps, with no horizontal scroll at 360 px. Check: `tests/layout.spec.ts` › "long names and titles wrap without horizontal scroll".
- A visitor has JavaScript turned off -> every page and the PDF link work; only visitor stats and the theme switch are lost, and the theme follows the device setting (AC-23).
- An ad blocker blocks the analytics beacon -> the site works as normal. Check: `tests/analytics.spec.ts` › "site works when the beacon is blocked".
- The browser blocks storage (some private modes and privacy settings) -> the theme switch still works on the current page; the choice just isn't remembered. Check: `tests/theme.spec.ts` › "switch still works when browser storage is blocked".
- PDF generation fails during the build (for example, the browser is missing) -> the build fails; an old or missing PDF is never shipped. Checks: `tests/cv-pdf.spec.ts` › "PDF step fails loudly" and "a real build fails, and ships no PDF, when the browser is missing".
- The visitor prints the CV page from the browser -> the result matches the generated PDF, in the light theme (covered by AC-7 and AC-22).
- Placeholder text is still present at release time -> `npm run check:content` fails, and the site must not be published until it passes.
- The email address is harvested by spam bots, since the site is public and indexed -> the site shows a separate alias, never the owner's personal address, so a flooded alias can be replaced.

## Constraints
- Astro with static output, TypeScript in strict mode, npm, Node 22 LTS (pinned in `.nvmrc`).
- No server code, no database and no secrets in this version. Only two public settings (see below).
- No JavaScript files from our own code are shipped. The one exception is a small inline theme script in each page, and every page works without it. The only third-party script is the optional Cloudflare Web Analytics beacon.
- Accessibility: WCAG 2.2 AA, checked by axe on every page. axe catches roughly a third to half of WCAG problems, so keyboard and print checks are added as their own criteria.
- Performance: Lighthouse mobile score of at least 90 in each category.
- Privacy: no cookies and no consent banner. The only browser storage is one localStorage entry, `theme`, written only when the visitor uses the theme switch; it never leaves the browser. No visitor data is collected beyond what Cloudflare Web Analytics processes.
- Cost ceiling: 0 SEK a month for hosting, analytics and CI (free tiers; GitHub Actions runs free on standard runners for public repos). A custom domain, if chosen, is the only cost.
- Content language: English only.
- Development dependencies, approved by the owner on 2026-12-02: `astro`, `@astrojs/check`, `typescript` (held at 6.x, because `@astrojs/check` doesn't support 7 yet), `@playwright/test`, `@axe-core/playwright`, `@lhci/cli` and `pdfjs-dist` (the PDF text reader for AC-6).

## Secrets and settings
Each secret and setting by name, what it is for and where it is set. Names only: secret values live only in the platform's secret store, never in this file, the README, code, the repo, a prompt or the chat.
- No secrets in this version.
- `PUBLIC_SITE_URL` (public setting): the site's final address, used for canonical links. Set in the hosting platform's build settings; on your own computer, in `.env.local`.
- `PUBLIC_CF_ANALYTICS_TOKEN` (public setting): the Cloudflare Web Analytics site token. It is visible in the page by design, so it is not a secret. Set in the hosting platform's build settings only; left unset locally and in CI, so no stats are sent from there.
- `CHROME_PATH` (optional local setting, not a secret): the path to a Chrome or Chromium binary for the tests, the PDF step and Lighthouse, on machines where Playwright can't install its own browser. Set in the shell; unset in CI.

## Proof of done
- Every acceptance criterion's check passes, with the commands and output in the pull request.
- The spec-reviewer subagent reports no correctness gaps.
- Any criterion that could not be verified is listed with the reason.

## Open questions
- Hosting and domain: the site will be built in GitHub Actions and the finished files uploaded to Cloudflare (see the decision log). Still open: the address, which decides `PUBLIC_SITE_URL`, and the deploy workflow. That workflow needs a Cloudflare API token as a GitHub repository secret, so it comes in its own pull request, with a plan the owner approves first.
- Email alias: decided, but not created yet. The About page keeps a `[PLACEHOLDER]` email until it exists, so `npm run check:content` blocks release until then.
- Cloudflare account: accepted, but not created yet. Until it exists, `PUBLIC_CF_ANALYTICS_TOKEN` stays unset and the site sends no stats (AC-15).
- Required checks: when the CI workflow lands, add its jobs as required status checks to the `main` ruleset, so a failing check blocks the merge.
- CodeQL: default setup is on but has no languages yet, because the repo has no code. GitHub adds JavaScript/TypeScript and GitHub Actions by itself once the scaffold pull request merges, and drops any language whose scan fails. After that merge, the owner checks under Settings, Advanced Security, CodeQL analysis that both languages are listed and the first scan passed.

## Decision log
| Decision | Why | Rejected alternatives |
| --- | --- | --- |
| Build with Claude Code in this repo, not Lovable | Full control over the code and the security rules in CLAUDE.md | Lovable synced to GitHub; Lovable plus Claude Code on the same repo |
| Static site, no backend in version 1 | No secrets, very little to attack, free hosting | One contact form with an email API; login and a database |
| Astro | Made for content sites; content is written in Markdown; no JavaScript is shipped by default | Vite + React; plain HTML and CSS |
| English only | One language to write and test; reaches international readers | Swedish only; English and Swedish |
| Version 1 is About and CV only; hobby projects move to version 2 | Keep the first version small and shippable | Projects in version 1; a "coming soon" projects page |
| About and CV as two pages (`/` and `/cv/`) | The CV page prints cleanly to PDF without the bio and navigation | One combined page |
| Public and indexed | The site works as a CV the owner can share with anyone | Public but unlisted (noindex); private behind a login |
| Contact links: LinkedIn, GitHub and email | Owner's choice | No contact links |
| The CV PDF is generated from the CV page in every build | One source, so the PDF can't drift from the page; reuses the Playwright browser from the tests | A PDF made by hand; PDF only |
| Cookie-free stats with Cloudflare Web Analytics | Visitor counts without cookies or a consent banner | No tracking; Google Analytics |
| Text starts as placeholders that the owner fills in, guarded by a release check | No made-up facts on a public page | The owner pastes text later; Claude drafts the text |
| Checks: type check, build, browser tests, WCAG 2.2 AA scan and Lighthouse at 90 or above | Owner picked all four kinds of check; AA is the current standard | Accessibility scan limited to serious and critical issues |
| CI workflow on every pull request, added in the scaffold pull request | The owner approved a workflow. It is added together with `package.json` so it has something to run; added now, it would fail on every pull request | Claude runs the checks by hand and pastes the output |
| Hosting decided later | Not needed until there is a site to deploy | Cloudflare Pages; Netlify; GitHub Pages |
| Show a separate email alias, not the personal address | The page is public and indexed, so the address will attract spam; an alias can be replaced | The owner's personal address |
| Cloudflare Web Analytics needs a free Cloudflare account; the owner accepts that | Cookie-free stats are free there, even with hosting elsewhere | Self-hosted stats; no stats |
| Make the repo public and protect `main` with a ruleset (pull request required, no force pushes, no deletion), plus Dependabot alerts and secret scanning with push protection | Branch protection and secret scanning are free on public repos, and nothing in the repo is secret | GitHub Pro (about USD 4 a month); a private repo with no protection |
| Light and dark themes in version 1, with a switch in the header | The owner wants dark mode. WCAG doesn't forbid it; both themes must meet AA contrast, and axe checks both | Light only (the earlier non-goal) |
| Default theme follows the device setting | Phones and Macs set to Automatic already switch at sunset and sunrise, with no location request, and it works without JavaScript | Guessing sunset from the time zone; real sunset from the location permission; fixed clock hours |
| Remember the theme choice in one localStorage entry, `theme` | The choice holds across pages. It is a setting the visitor asked for, not tracking, so it needs no consent banner | Not remembering it (the choice resets on every page) |
| Allow one small inline script for the theme switch | A switch can't work without JavaScript; inlining it keeps zero script files and no extra request | No switch (device setting only); a CSS-only switch that forgets the choice on every page |
| Minimal, typographic style with system fonts | Owner's choice. System fonts need no third-party request and load instantly | Warm editorial style; web fonts |
| `CHROME_PATH` lets the tests, the PDF step and Lighthouse use an installed Chrome | Some machines, such as the Claude cloud container, can't download Playwright's browser; Lighthouse already reads this variable | A separate variable for each tool |
| AC-1 names the one-time browser install (`npx playwright install chromium`) | The build renders the PDF in Chromium, and `npm ci` doesn't download browsers. Downloading one on every install (a `postinstall` script) would add about 150 MB to each install and break installs where the download is blocked | A `postinstall` script that downloads Chromium |
| Build the site in GitHub Actions and upload the finished files to Cloudflare, instead of building on Cloudflare | Cloudflare's build image lists only 1 of the about 20 system libraries Chromium needs (checked against Cloudflare's docs on 2026-12-02) and documents no way to install more, so the PDF step would most likely fail there. GitHub Actions runs Chromium, as CI shows | Building on Cloudflare with libraries unpacked by hand; Cloudflare Browser Run (hosted Chrome: needs an API token and adds a second PDF engine); a PDF library with no browser (its own layout to maintain); no generated PDF |
| Privacy page text follows Cloudflare's current Web Analytics docs | Checked on 2026-12-02: the docs list the collected dimensions, say no cookies, localStorage or fingerprinting, and say full records are kept 7 days, then about 10% long-term | The first draft, which claimed totals only, IP-based country and no cross-site tracking without a source |
