# SPEC: Portfolio site, version 1 (About and CV)

## Problem
The owner, a product manager, has no single up-to-date home for their professional profile. The CV lives in separate documents and on LinkedIn, so keeping one current version and sharing a link or PDF takes manual work every time. Later, the owner also wants a place to show the hobby projects they build.

The owner also wants the site to feel personal rather than like a template: a live 3D view of Stockholm's Vasastan district behind the About page, ending at a window where a figure with the owner's face sits typing.

## Users and situation
- Primary: the owner. They keep their profile and CV in one place, edit it in plain text files, and share a link or a PDF when needed.
- Secondary: anyone who gets the link or finds the site through search, such as recruiters or people in their network. They read on a phone or a laptop, usually for under a minute, and want to know who the owner is, what they have done and how to reach them.

## Scope
- In: an About page at `/`:
  - a hero: the owner's name (the page's only level-1 heading), headline · location, the `summary` as the intro line, and one "Read my CV" button (a link to `/cv/`);
  - an About section headed by the new `tagline`, with the bio (the body of `profile.md`) and an optional portrait that stays hidden until the owner adds the photo;
  - three numbered principles (the new `principles` field);
  - "Recent roles" and "Certifications", styled as cards;
  - "Contact": LinkedIn, GitHub and the email alias, with the email shown prominently.
- In: a CV page at `/cv/` with the header block (name, headline, contact links and "Download PDF"), the profile, Experience with highlight bullets, Education, Certifications, Skills (in their groups: chips on screen, plain lists in print and the PDF) and Languages (the new `languages` field: language and level).
- In: a CV PDF at `/cv.pdf`, generated from the CV page in every build so the two can't drift apart.
- In: a privacy note at `/privacy/` and a custom 404 page.
- In: the design's look on every page (see "The look" below), and a footer with © year and name, the Privacy link and "Back to top".
- In: a live 3D background on the About page (see "The 3D background"): the real Vasastan from OpenStreetMap plus one fictional street, seasons from the visitor's date, day and night from the theme, traffic and pedestrians, and a camera that follows the scroll and ends at the window on the 4th storey of a house on the fictional street. A figure with the owner's 3D head sits at a desk there, typing (see "The avatar").
- In: a still image of the scene's opening view, in a day and a night version. It is the background on CV, privacy and 404, and on About whenever the live scene doesn't run.
- In: a pause button for the live scene, and a visible credit for the map data that links to the site's own copy of the map file at `/map/vasastan.json`.
- In: a manual tool in `tools/vasastan-map/` (Python 3, standard library only) that rebuilds the map file from a new OpenStreetMap download.
- In: cookie-free visitor stats (Cloudflare Web Analytics), switched on only when `PUBLIC_CF_ANALYTICS_TOKEN` is set at build time.
- In: a light and a dark theme. The default follows the visitor's device setting; a switch in the header lets the visitor choose, and the choice is remembered in one browser storage entry named `theme`. The 3D background and the still image follow the theme: day in light, night in dark.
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
- Not: any of the design's text. Every word in the design is a stand-in (the name, companies, city, email and principles). Content comes only from `src/content/profile.md` and `src/content/cv.md`.
- Not: the design's "Now" and "Local time" cards, tags in the hero, or Substack and Are.na links.
- Not: the live scene on CV, privacy or 404 (they show the still image), and no scene in print or the PDF.
- Not: web fonts or any font download.
- Not: remembering the pause choice. That would need new browser storage.
- Not: running the Python tool in the build or in CI, or calling the public Overpass servers (the OpenStreetMap query service) from a script.
- Not committed: the raw OpenStreetMap download, the design canvas files (`RealVasastan.dc.html`, `art6.js`, `assemble.py`), original photos of the owner, or a service's original 3D model download.

## The look
The Console palette, by role:

| Role | Dark theme | Light theme |
| --- | --- | --- |
| Page background | Midnight `#0A0E13` | Paper `#F1F3EF` |
| Panel | Panel `#0F151C` | Panel `#E7EBE5` |
| Raised panel | Raised `#16202A` | Raised `#DCE2DB` |
| Text | Fog `#D9E2EA` | Ink `#0E1712` |
| Secondary text | Slate `#7F8D9B` | Moss `#56635B` |
| Accent | Phosphor `#5FE3B5` | Pine `#0A6E4C` |
| Line | Line `#1E2833` | Line `#C9D1CA` |

- Headings: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`. Body text: `system-ui, sans-serif`. These are fonts already on the visitor's device: Iowan Old Style on Apple devices, Palatino or Palatino Linotype on most others, Georgia everywhere. Nothing is downloaded.
- Cards are frosted glass: a see-through panel colour with the background blurred behind it (CSS `backdrop-filter`).
- Contrast, calculated on 2026-12-04: on solid panels every text colour passes WCAG AA in both themes (the lowest is 4.76:1, Pine on Raised). Line colours are decorative, and no control relies on them to be seen (WCAG 1.4.11).
- Known risk: on the design's 60% glass, secondary text (Slate, Moss) falls to about 1.4:1 over pure white in the dark theme and 1.9:1 over pure black in the light theme; AA needs 4.5:1. Real frames are blurred and less extreme, so measured numbers will be better. AC-38 measures this against real frames. If it fails, the remedies in order: make the glass more opaque, then use Fog or Ink for text on glass. More blur alone doesn't fix contrast.

## The 3D background
- Where: the live scene runs on About only. CV, privacy and 404 show the still image.
- When: the scene's files are requested only after the page's `load` event (when the page and its images have finished loading), and only on a capable device:
  - WebGL 2 (the browser's 3D graphics interface) starts, and not on a software renderer (one that draws on the processor instead of a graphics card): no "major performance caveat", and the renderer isn't a known software one by name (SwiftShader, llvmpipe, Microsoft Basic Render Driver). Both are needed: measured on 2026-12-04, headless Chrome 158 starts WebGL 2 on SwiftShader without reporting a performance caveat;
  - the visitor hasn't asked for reduced motion (`prefers-reduced-motion`);
  - the visitor hasn't asked to save data (Save-Data).
  - Adding `?scene=force` to the address skips only the software-renderer check: never reduced motion, Save-Data or a missing WebGL 2. Lighthouse and the browser tests use it, because their browser has no graphics card and would otherwise always get the still image. A visitor can use it too; it does no harm.
  - So that a test can't pass on the still image by accident, Lighthouse and the browser tests launch Chrome with `--enable-unsafe-swiftshader` (some Chrome versions refuse software WebGL without it), and every forced run must show that the scene drew its first frame: the scene records a `scene-first-frame` performance mark (a named timestamp that Lighthouse reports).
- How it loads: the scene loader is a small inline script. After `load` it loads the scene with a dynamic import, which adds no `<script src>` element, so the analytics and privacy checks that count script elements (AC-15, AC-16) stay as they are.
- What everyone else sees: the still image, in the version that matches the theme. That covers visitors without JavaScript, with reduced motion, on devices that aren't capable, and cases where WebGL fails, the browser drops it ("context lost": the browser takes back the 3D graphics, for example under memory pressure), or a scene file fails to download.
- About starts with the still image and fades over to the live scene once its first frame is drawn. The still image shows the same camera view as that first frame, but in one season and the full setting, so in other seasons or on the low setting the fade shows the difference; it doesn't jump to another place.
- Behaviour, ported from the design: seasons follow the visitor's local date (December–February winter, March–May spring, June–August summer, September–November autumn), with Christmas decorations from 1 December to 13 January. Day in the light theme, night in the dark theme. Traffic and pedestrians move. The camera follows the scroll from the opening view at the top of the page to the 4th-storey window at the bottom. It never passes through a building, and it leans slightly with the mouse.
- Pause: a visible button, reachable by keyboard, stops and restarts the drawing (WCAG 2.2.2 Pause, Stop, Hide). The choice is not remembered.
- Credit: "Map data © OpenStreetMap contributors · one street is fictional · map file (ODbL)", visible on every page that shows the scene or its still image. "Map data © OpenStreetMap contributors" links to https://www.openstreetmap.org/copyright, and "one street is fictional · map file (ODbL)" links to `/map/vasastan.json`.
- Not shown in print or in the PDF: the canvas, the still image, the credit and the pause button are all hidden.
- Self-hosted only: three.js, the scene code, the map file, the still images and the 3D head are served from the site itself. The scene makes no request to another site and stores nothing in the browser.

### Detail settings
| | Full setting | Low setting |
| --- | --- | --- |
| Used on | devices that don't meet the low rule | a viewport under 768 px wide, a touch screen as the main pointer, or under 4 GB memory or 4 processor cores where the browser reports them |
| Trees | today's (2,636) | at most 900 |
| Vehicles | today's (128) | at most 40 |
| Pedestrians | today's (280) | at most 90 |
| Shadows | on | off |
| Pixel ratio (screen pixels drawn per CSS pixel; lower is cheaper) | at most 1.75 | at most 1.25 |

Both settings also lower the pixel ratio on their own when frames come too slowly, as the design already does. The low-setting numbers are proposals; the owner approves the final numbers in PR 3.

### Performance plan
Today's design (measured 2026-12-04 with three.js 0.158.0): about 325 KB compressed (three.js 162 KB, map file 137 KB, scene code 26 KB), 150 meshes, about 722,000 vertices, 2,636 trees, 128 vehicles and 280 pedestrians, built all at once on the page.
1. No freezing. The geometry is built in a background thread (a Web Worker: a script that runs beside the page without blocking it) and handed to the page in small steps; uploads to the graphics card also happen in steps. Building the geometry ahead of time into a file was ruled out: it would be about 32 MB of vertex data against the 0.4 MB map file (0.14 MB compressed). Measured as Total Blocking Time (the time the page can't respond to taps while it starts up) and the longest single task (AC-39).
2. A low setting for phones (table above, AC-40).
3. No drawing while the tab is hidden or the scene is off screen (AC-41).
4. At most 30 frames a second (AC-42). The design already caps at about 30.
5. The still image when WebGL fails, the browser drops it, or a file fails to download (AC-30).
6. Lighthouse mobile at least 90 on every page with the scene in place, measured with `?scene=force`, plus a check on the owner's own phone (AC-13, AC-44).

If mobile can't reach 90, cut in this order, measuring after each step. Each cut is the owner's call in PR 3. Cuts 1, 4 and 5 change what AC-26 or AC-13 can check, so if the owner picks one, those criteria are rewritten in the same pull request and logged; with cut 4 or 5, Lighthouse still measures the scene in a desktop run with `?scene=force`.
1. No frosted-glass blur on phones (blurring a moving background on every frame is costly); keep the see-through tint.
2. Fewer trees, vehicles and pedestrians in the low setting.
3. Pixel ratio 1.0 on phones.
4. On phones, start the scene only after the first scroll or when the browser is idle.
5. The still image only on phones; the live scene stays on larger screens.

## The avatar
- The owner's choice (2026-12-04): a 3D head made by an online service from the owner's photos, on the figure at the window. The owner chose it over the recommended photo face, accepting the trade-offs below.
- Approach: the service's head replaces only the stand-in's round head. The body, the typing hands, the head bob and the blinking cursor stay as they are, so the body needs no rig (the joints and controls that let a 3D model move). The grin comes from the model's built-in expressions (morph targets: stored face shapes the code can blend in) if it has them, or else from a grinning source photo. If it has a blink shape, it blinks.
- Order of work (PR 4):
  1. Claude presents two or three services, each with its name, its licence, and its terms on storing, training on and deleting uploaded photos. Nothing is uploaded until the owner has seen these and said yes to one.
  2. The owner makes the head with the approved service.
  3. Claude reduces the model for the web (fewer triangles, a texture of at most 1024 px), strips all metadata, and shows the owner the exact file (renders from the camera's end position, plus its SHA-256 fingerprint) before committing it. If that processing needs a tool the repo doesn't have, for example a glTF optimizer (glTF is the standard 3D model file format), Claude asks first.
- Size and loading: at most 300 KB compressed, requested only once the visitor scrolls far enough for the room to appear (40% of the page). Until it arrives, or if it fails, the stand-in head stays.
- Trade-offs the owner accepted: at the camera's end position the head is about 130 px tall on a desktop and about 50 px on a phone, seen 27° from the side, so most of a lifelike model's detail is lost; such models are typically 1–5 MB before reduction; the owner's face is uploaded to a third party under its terms; and the model's licence must allow the file in a public repo, not only display on a site.

## Personal images and models
These rules apply to the portrait and the 3D head, and to any later image or model of the owner. Git keeps every committed file in this public repo's history for good.
- Commit only a cropped, downscaled, processed file: the portrait at most 1600 px on its long side, the 3D head's texture at most 1024 px. Never commit an original photo or a service's original download.
- Strip all metadata (EXIF, GPS, XMP, IPTC, comments, and the `extras` fields of a glTF file), and verify with a test that it's gone (AC-48).
- Show the owner the exact file and its SHA-256 before committing it. The committed file must match the approved fingerprint, which is recorded in `src/assets/personal/approved.json`.
- Upload nothing to any service until the owner has seen its name and its terms on storing and training, and said yes.
- Originals stay outside the repo folder while they're being processed. Claude never deletes the owner's own files, and asks before deleting its own working copies (CLAUDE.md: data deletion needs the owner's yes).

## Acceptance criteria
Each criterion is one observable behavior plus the check that returns pass or fail. "PR" says in which pull request a new or rewritten criterion is delivered; "done" means it passed in version 1 and still has to pass.

| ID | Given / When / Then | Check that proves it | Kind | PR |
| --- | --- | --- | --- | --- |
| AC-1 | Given a clean checkout and Playwright's Chromium installed once (`npx playwright install chromium`, or `CHROME_PATH` set), when `npm ci && npm run build` runs, then it exits 0 and writes `dist/index.html`, `dist/cv/index.html`, `dist/privacy/index.html`, `dist/404.html` and `dist/cv.pdf` | `tests/build-output.spec.ts` › "build writes every required file" | unit | done |
| AC-2 | Given the source code, when `npm run check` runs, then Astro's type check reports 0 errors | `npm run check` exits 0 (CI job `check`) | unit | done |
| AC-3 | (Rewritten for the scene.) Given the build output: CV, privacy and 404 each have exactly one script of their own, the inline theme script, and load no script files. About has the inline theme script and the inline scene loader, and nothing else of its own. The only JavaScript files in `dist/` are the scene's (the scene code with three.js, in one or more parts, and the background-thread worker), all on the site itself. No source maps are shipped, and the bundle keeps three.js's MIT licence notice. The analytics beacon is loaded from Cloudflare, not bundled | `tests/build-output.spec.ts` › "only the About page ships scene scripts" | unit | 3 |
| AC-4 | (Rewritten for the new About page.) Given a visitor opens `/`, then they see: one level-1 heading with the owner's name; the headline and location; the `summary` as the intro line; exactly one link named "Read my CV", which goes to `/cv/`; a level-2 heading with the `tagline`, followed by the bio; the three principles as a numbered list; "Recent roles" and "Certifications" as cards; and a "Contact" section with exactly one link whose address starts with each of `https://www.linkedin.com/in/`, `https://github.com/` and `mailto:`, each with more after that start, where the email address is shown as text in a larger size than the other contact links. There are no hero tags and no "Now" or "Local time" cards | `tests/about.spec.ts` › "about page shows hero, tagline, bio, principles, roles, certifications and contact" | browser | 2 |
| AC-5 | (Rewritten: adds Languages, and checks the header block, profile and highlights.) Given a visitor opens `/cv/`, then they see a header block with the owner's name as the level-1 heading, the headline, the contact links and a "Download PDF" link to `/cv.pdf` that answers with status 200 and content type `application/pdf`; the profile paragraph; sections headed Experience (each role with its highlight bullets), Education, Certifications, Skills (each item under its group name) and Languages (each language with its level) | `tests/cv.spec.ts` › "CV page has all sections and a working PDF link" | browser | 2 |
| AC-6 | (Rewritten: adds Languages and every skill.) Given the build, when `dist/cv.pdf` is read, then it is a valid PDF, and its text contains the owner's name, every section heading from the CV page, every skill, and each language with its level | `tests/cv-pdf.spec.ts` › "PDF matches the CV page" | unit | 2 |
| AC-7 | Given the CV page in print mode, then the site header, navigation and footer are hidden and the CV content is visible | `tests/cv.spec.ts` › "print view shows only the CV" | browser | done |
| AC-8 | Given every page, when each internal link is followed, then it answers with status 200, and the header marks the current page with `aria-current="page"` | `tests/links.spec.ts` › "no broken internal links" | browser | done |
| AC-9 | Given a visitor opens an address that doesn't exist, then the 404 page is shown with a link back to `/` | `tests/not-found.spec.ts` › "unknown address shows 404 page" | browser | done |
| AC-10 | Given each page (`/`, `/cv/`, `/privacy/`, 404) in the light theme, the dark theme set by the device, and the dark theme chosen with the switch, when axe runs with the WCAG 2.0, 2.1 and 2.2 A and AA rules, then it reports 0 violations. (axe can't judge text over the moving scene or blurred glass; AC-38 covers that) | `tests/a11y.spec.ts` › "<page> has no WCAG 2.2 AA violations (<theme> theme)" | browser | done |
| AC-11 | Given each page, when a keyboard user presses Tab from the top, then the first stop is a "Skip to content" link and every link on the page is reachable | `tests/a11y.spec.ts` › "keyboard reaches every link, skip link first" | browser | done |
| AC-12 | (Rewritten: adds the scene.) Given each page at 360 px and 1280 px wide, with the scene forced on for About, and About again after the window is resized from 1280 to 360 px while the scene runs, then the page has no horizontal scroll | `tests/layout.spec.ts` › "no horizontal scroll at 360 and 1280 px, also after resizing with the scene running" | browser | 3 |
| AC-13 | (Rewritten: the scene is in place.) Given each page, and About with the live scene forced on (`/?scene=force`), when Lighthouse runs in mobile mode, then the performance, accessibility, best practices and SEO scores are each at least 90, and every forced run recorded the `scene-first-frame` mark and requested the scene's files (so the score is the scene's, not the still image's) | `npm run test:perf` (assertions in `lighthouserc.json`, plus `scripts/lighthouse-scene-ran.mjs`, which reads the reports and fails if a forced run didn't draw the scene) | browser | 3 |
| AC-14 | Given each page, then it has `lang="en"`, a unique `<title>`, a meta description and no `noindex`, and `/robots.txt` allows all crawlers | `tests/seo.spec.ts` › "pages are indexable" | browser | done |
| AC-15 | (Rewritten: covers the scene.) Given a build without `PUBLIC_CF_ANALYTICS_TOKEN`, when any page loads, including About with the scene forced on (after its first frame is drawn) and scrolled to the end (so the 3D head loads, from PR 4), then no request goes to another site; no cookie, service worker, Cache Storage or IndexedDB entry is created; and the only browser storage entry is `theme`, written only when the visitor uses the switch (see AC-21) | `tests/privacy.spec.ts` › "no tracking without token" | browser | 3 (head: 4) |
| AC-16 | Given a build with `PUBLIC_CF_ANALYTICS_TOKEN=test-token`, when any page loads, then exactly one Cloudflare Web Analytics beacon script with that token is on the page, and no cookie or browser storage entry is set | `npm run test:analytics` › `tests/analytics.spec.ts` › "beacon present, still no cookies" | browser | done |
| AC-17 | Given any page, then the footer links to `/privacy/`, and that page says what the visitor stats collect, that no cookies are used, how long Cloudflare keeps the records, and what the `theme` entry is | `tests/privacy.spec.ts` › "privacy note is linked and complete" | browser | done |
| AC-18 | Given a content file that still contains `[PLACEHOLDER]`, when `npm run check:content` runs, then it exits non-zero and lists each file and line; given no placeholders, it exits 0 | `tests/content-check.spec.ts` › "release check catches placeholders" | unit | done |
| AC-19 | Given a pull request to `main`, when GitHub Actions runs `.github/workflows/ci.yml`, then the jobs for type check, build, browser tests and Lighthouse each report pass or fail on the pull request | Manual: link to the green workflow run on the scaffold pull request | manual | done |
| AC-20 | Given a visitor who hasn't used the theme switch, when their device is set to light or dark, then every page shows the matching theme and nothing is stored | `tests/theme.spec.ts` › "default theme follows the device setting" | browser | done |
| AC-21 | Given any page, when the visitor uses the theme switch with a mouse or keyboard, then the theme flips, the switch reports its state (`aria-pressed`), the choice holds after moving to another page and reloading (also over the device setting), and the only browser storage entry is `theme` | `tests/theme.spec.ts` › "switch flips and remembers the theme" | browser | done |
| AC-22 | Given the dark theme, when the CV page is printed, then it prints in the light theme (dark text on a white background); the PDF is always built in the light theme | `tests/theme.spec.ts` › "print is always light" | browser | done |
| AC-23 | Given JavaScript is turned off, then every page follows the device setting, the theme switch is hidden, and the CV, PDF and privacy links work | `tests/no-js.spec.ts` › "site works without JavaScript" | browser | done |
| AC-24 | Given the content schema, then `profile.md` takes a `tagline`, exactly three `principles` and an optional `portrait` (image, alt text and an optional caption), and `cv.md` takes `languages` (each a language and a level); when any of these holds `[PLACEHOLDER]` text, `npm run check:content` lists that line. In PR 2 the real files get the new fields: the tagline, the three principles, the portrait's alt text and the languages as `[PLACEHOLDER]` text, and the portrait's image left empty, so it stays hidden | `tests/content-check.spec.ts` › "release check catches the new placeholder fields" (on test copies of the files) and `tests/content-schema.spec.ts` › "content schema accepts the new fields and rejects invalid ones"; PR 2 pastes the `npm run check:content` output listing the new lines | unit + manual | 2 |
| AC-25 | Given no portrait image in `profile.md`, then About shows no image, no empty frame and no alt text. Given an image, then About shows it as an optimized image (WebP or AVIF, with width and height set, in at most three sizes) with its alt text and, if set, its caption | `tests/portrait.spec.ts` › "portrait hidden without a photo, optimized with one" (the second case uses a neutral test image, never a photo of the owner) | browser | 2 |
| AC-26 | Given each page in each theme, then the page background, panel, raised panel, text, secondary text, accent and line colours are the palette's exact values (see "The look"), headings use the serif stack and body text uses `system-ui`, cards have a see-through panel colour with a blur behind them, and no font file is requested | `tests/look.spec.ts` › "palette, fonts and glass match the design (<theme> theme)" | browser | 2 |
| AC-27 | Given any page, then the footer shows "©", the current year and the owner's name, a Privacy link and a "Back to top" link that takes the view and keyboard focus to the top of the page; there are no Substack or Are.na links | `tests/footer.spec.ts` › "footer has year, name, privacy and back to top" | browser | 2 |
| AC-28 | Given the CV page on screen, then each skill group's items are list items shown as chips (rounded, with a fill). In print and in the PDF they are plain lists under their group names, with no chip fills or borders | `tests/cv.spec.ts` › "skills are chips on screen and plain lists in print" | browser | 2 |
| AC-29 | Given About on a capable device (simulated with `?scene=force`), then no scene file (three.js, scene code, worker, map file) is requested before the page's `load` event, and the live scene replaces the still image once its first frame is drawn. Given a device that isn't capable, then no scene file is requested at all: a software renderer (the test browser itself, without `?scene=force`), and, with `?scene=force`, reduced motion, Save-Data, or no WebGL 2 | `tests/scene-loading.spec.ts` › "scene loads after the load event, only on capable devices" | browser | 3 |
| AC-30 | Given About with JavaScript off, with reduced motion (also when it is turned on while the scene runs), when WebGL 2 can't start, when the browser drops the WebGL context while the scene runs, or when a scene file fails to download, then the still image in the theme's version is shown, no canvas is visible, the pause button is hidden, no error appears on the page, and after a dropped context the scene doesn't restart during that visit | `tests/scene-fallback.spec.ts` › "still image without JavaScript, with reduced motion and on WebGL failure" | browser | 3 |
| AC-31 | Given CV, privacy and 404 (and About without the live scene), then the still image is the day version in the light theme and the night version in the dark theme, it changes when the theme switch is used, and only the version on screen is downloaded | `tests/still-image.spec.ts` › "still image follows the theme and downloads once" | browser | 3 |
| AC-32 | Given the live scene runs, then a "Pause background" button is visible, reachable with Tab, shows a visible focus ring and reports its state with `aria-pressed`. Pressing it stops the drawing (no new frames) until it is pressed again. The button is absent whenever the live scene doesn't run. With the scene running and the button showing, axe reports 0 violations on About in both themes | `tests/scene-pause.spec.ts` › "pause button stops and restarts drawing" and `tests/a11y.spec.ts` › "About with the live scene has no WCAG 2.2 AA violations (<theme> theme)" | browser | 3 |
| AC-33 | Given the live scene, then it starts in day for the light theme and night for the dark theme (including a saved `theme`, and a switch used before the first frame), and when the theme switch flips the theme, or the device setting changes with no saved choice, the scene reaches the other mode within 2 seconds | `tests/scene-theme.spec.ts` › "scene follows the theme switch" (reads the scene's mode and checks that night frames are darker than day frames) | browser | 3 |
| AC-34 | Given the visitor's local date, then the scene shows winter (December–February), spring (March–May), summer (June–August) or autumn (September–November), with Christmas decorations from 1 December to 13 January | `tests/scene-season.spec.ts` › "season follows the visitor's date" (fixed clock) | browser | 3 |
| AC-35 | Given the ported scene module, built with each season and Christmas, in day and night and in both detail settings, then it builds without errors or NaN (not-a-number) values; the camera path from the top to the 4th-storey window never enters a building, also while it eases after a jump from the bottom to the top (the camera eases its progress along the path, never its position, so it can't cut through a building); and vehicles and pedestrians move between frames. In the browser, with the scene forced on, the camera is at the opening view at the top of the page and at the window when scrolled to the bottom | `tests/scene-smoke.spec.ts` (ported from the design's `smoke.js`) › "every season builds in day and night", "camera path never enters a building", "traffic and pedestrians move"; `tests/scene-camera.spec.ts` › "camera follows the scroll to the window" | unit + browser | 3 |
| AC-36 | Given any page that shows the scene or its still image, then the credit "Map data © OpenStreetMap contributors · one street is fictional · map file (ODbL)" is visible on screen in both themes. Its first link goes to `https://www.openstreetmap.org/copyright`, its second to `/map/vasastan.json`, both are reachable with Tab, and `/map/vasastan.json` answers 200 with JSON whose SHA-256 is `4a5a0c3974f48ae81ce096468a75ca56c91764436aac3d92e91db8140670fa9a` (the approved file, byte for byte) | `tests/scene-credit.spec.ts` › "credit is visible and its links work" | browser | 3 |
| AC-37 | Given any page in print mode, then the canvas, the still image, the credit and the pause button are hidden; given the build, the CV PDF contains no image | `tests/scene-print.spec.ts` › "print view shows no scene" (About with the scene forced on, and CV) and `tests/cv-pdf.spec.ts` › "PDF has no scene image" | browser | 3 |
| AC-38 | Given each theme, its lightest and darkest scene colours are measured: from frames of the four seasons and Christmas, at 10 scroll positions, at 360 and 1280 px wide, in the theme's mode (day for light, night for dark), once blurred like the glass and once unblurred. Then, on About at 360 and 1280 px with each of those colours held behind the page, every text over the scene has a contrast of at least 4.5:1 (3:1 for large text): text on glass against the glass over the blurred colours, text directly on the scene (such as the hero) against the unblurred ones. The pause button's outline and icon and the focus rings reach 3:1 (WCAG 1.4.11). The same holds on CV, privacy and 404 over the still image. The measured colours are stored in `tests/fixtures/scene-extremes.json` with a fingerprint of the scene code and the map file, and a test fails when the scene changes without measuring again | `tests/scene-contrast.spec.ts` › "text over the scene passes AA (<theme> theme, <width>, <colour>)" and "scene extremes are up to date"; measured by `npm run scene:extremes` | browser | 3 |
| AC-39 | Given About with the scene forced on, then a mobile Lighthouse run reports a Total Blocking Time of at most 200 ms. With the CPU slowed 4×, no single main-thread task from navigation until 5 seconds after the scene's first frame lasts longer than 200 ms | `npm run test:perf` (TBT assertion in `lighthouserc.json`) and `tests/scene-perf.spec.ts` › "setup never blocks the page for long" | browser | 3 |
| AC-40 | Given a device that meets the low-setting rule (see "Detail settings"), then the scene uses the low setting; otherwise it uses the full setting. Each setting stays within its limits for trees, vehicles, pedestrians, shadows and pixel ratio | `tests/scene-smoke.spec.ts` › "each detail setting stays within its limits" and `tests/scene-detail.spec.ts` › "phones get the low setting" (phone emulation) | unit + browser | 3 |
| AC-41 | Given the live scene, when the tab is hidden or the canvas is fully off screen, then it draws no frames, and it resumes when it's visible again | `tests/scene-pause.spec.ts` › "no drawing while hidden or off screen" | browser | 3 |
| AC-42 | Given the live scene on a 60 or 120 Hz screen, then it draws at most 30 frames a second | `tests/scene-pause.spec.ts` › "frame rate is capped at 30" (browser count) and `tests/scene-smoke.spec.ts` › "frame timer caps at 30 at 60 and 120 Hz" (fake clock) | unit + browser | 3 |
| AC-43 | Given the build, then the scene's files (three.js and scene code, worker, map file) add up to at most 350 KB gzip-compressed, and each still image version is at most 150 KB at its largest size | `tests/build-output.spec.ts` › "scene stays within its size budget" | unit | 3 |
| AC-44 | Given the owner's own phone, on About: the text is readable at once, the scene starts after the page loads, scrolling stays smooth, the camera reaches the window, and the theme switch and the pause button work | Manual: the owner's report in PR 3 | manual | 3 |
| AC-45 | Given `tools/vasastan-map/`, then its Python scripts import only Python's standard library and the tool's own modules, and neither the build nor CI runs it. Given the raw download in `tools/vasastan-map/raw/` (never committed), when `python3 -I process.py raw out.json` runs, then `out.json` matches `public/map/vasastan.json` byte for byte | `tests/tools.spec.ts` › "map tool uses only the standard library" and "map tool stays out of the build and CI" (no `package.json` script or workflow runs it); manual: the reproduced SHA-256, pasted in PR 3 | unit + manual | 3 |
| AC-46 | Given the live scene, then the figure at the window has the owner's 3D head on the existing body: the hands keep typing, the head keeps bobbing, the cursor keeps blinking, and the face grins. The head file is on the site itself, at most 300 KB gzip-compressed, and requested only once the scroll reaches 40% of the page. If it fails to load, the stand-in head stays and no error appears | `tests/scene-avatar.spec.ts` › "3D head loads late and falls back to the stand-in"; `tests/scene-smoke.spec.ts` › "figure keeps typing with the 3D head"; manual: the owner approves screenshots of the end view in both themes | browser + manual | 4 |
| AC-47 | Given the 3D head, then before any photo is uploaded, the owner has seen the service's name, its licence, and its terms on storing and training, and said yes. The licence allows the file in a public repo and on the site | Manual: PR 4 links the owner's approval and the licence, with the date checked | manual | 4 |
| AC-48 | Given every image or model of the owner in the repo (everything in `src/assets/personal/`), then each file is listed in `src/assets/personal/approved.json` with the SHA-256 the owner approved, and the file matches it. It carries no metadata (EXIF, GPS, XMP, IPTC, comments, or glTF `extras`). It stays within its size limit (portrait at most 1600 px on its long side, head texture at most 1024 px). The same metadata check passes on the built copies in `dist/`. The checker rejects made-up test files with EXIF, GPS, XMP or IPTC data, a glTF file with `extras`, a file missing from the list, and a file whose fingerprint differs (in `tests/fixtures/personal-images/`; none is a photo of the owner) | `tests/personal-images.spec.ts` › "personal images are approved, small and carry no metadata" and "checker rejects files with metadata, unlisted files and changed files"; manual: the owner's approval of each file in its pull request | unit + manual | 2 (rules), 4 (head) |
| AC-49 | Given the ported scene, then it draws no text from the design: the design's whiteboard words ("Roadmap", "Ship it", "+38%", "MVP", "v2") are stand-ins like the rest. Any text drawn into the scene comes from a list in the scene code that the owner approved, empty until the owner supplies words | `tests/scene-smoke.spec.ts` › "scene draws only approved text" (records every text the scene draws through the test canvas) | unit | 3 |

## Edge cases
- A contact field is left empty in the content file -> that link is not shown (never rendered with an empty address), and AC-4 fails until all three are filled in. Check: `tests/contact-links.spec.ts` › "empty contact fields are not shown".
- A very long name, job title or company name -> the text wraps, with no horizontal scroll at 360 px. Check: `tests/layout.spec.ts` › "long names and titles wrap without horizontal scroll".
- A visitor has JavaScript turned off -> every page and the PDF link work; only visitor stats, the theme switch and the live scene are lost, the theme follows the device setting (AC-23), and the still image is shown (AC-30).
- An ad blocker blocks the analytics beacon -> the site works as normal. Check: `tests/analytics.spec.ts` › "site works when the beacon is blocked".
- The browser blocks storage (some private modes and privacy settings) -> the theme switch still works on the current page; the choice just isn't remembered. The scene isn't affected, because it stores nothing. Checks: `tests/theme.spec.ts` › "switch still works when browser storage is blocked" and `tests/scene-theme.spec.ts` › "scene runs when browser storage is blocked".
- PDF generation fails during the build (for example, the browser is missing) -> the build fails; an old or missing PDF is never shipped. Checks: `tests/cv-pdf.spec.ts` › "PDF step fails loudly" and "a real build fails, and ships no PDF, when the browser is missing".
- The visitor prints the CV page from the browser -> the result matches the generated PDF, in the light theme, without the scene (covered by AC-7, AC-22 and AC-37).
- Placeholder text is still present at release time -> `npm run check:content` fails, and the site must not be published until it passes.
- The email address is harvested by spam bots, since the site is public and indexed -> the site shows a separate alias, never the owner's personal address, so a flooded alias can be replaced.
- `principles` doesn't have exactly three items, a language has no level, or a portrait image is set without alt text -> the build fails with a message that names the field. Check: `tests/content-schema.spec.ts` › "content schema accepts the new fields and rejects invalid ones" (PR 2).
- The owner decides against a portrait -> they delete the `portrait` block; the release check then has nothing to flag there.
- The map file, three.js or the worker fails to download (blocked or offline) -> the still image stays and no error appears (AC-30).
- The visitor resizes the window or turns the phone -> the canvas follows, with no horizontal scroll (AC-12).
- The visitor scrolls very fast or uses "Back to top" -> the camera eases along its path and never enters a building (AC-35).
- The theme switch is used while the scene is still loading -> the scene starts in the current theme (AC-33).
- The visitor's clock is wrong -> the season follows it anyway; the site asks no server for the time.
- The 3D head fails to load -> the stand-in head stays (AC-46).
- Lighthouse's browser has no graphics card -> it draws on a software renderer, which the capability rule treats as not capable, so without `?scene=force` it gets the still image. That's why AC-13 and AC-39 force the scene and check that it drew a frame.
- Text over the scene during the 2-second change between day and night after a theme switch -> those in-between frames aren't checked separately; AC-38 checks the end states.

## Constraints
- Astro with static output, TypeScript in strict mode, npm, Node 22 LTS (pinned in `.nvmrc`).
- No server code, no database and no secrets in this version. Only two public settings (see below).
- JavaScript: every page works without it. Each page's own scripts are the small inline theme script and, on About only, the scene loader. After the page has loaded, and only on a capable device, the loader downloads the scene's files from the site itself: three.js and the scene code, the background-thread worker, the map file and, later, the 3D head. CV, privacy and 404 ship no script files. The only third-party script is the optional Cloudflare Web Analytics beacon.
- Accessibility: WCAG 2.2 AA, checked by axe on every page. axe catches roughly a third to half of WCAG problems, so keyboard and print checks are added as their own criteria. The scene honours reduced motion and has a pause button (WCAG 2.2.2). Text over the scene is measured against real frames (AC-38), because axe can't judge it.
- Performance: a Lighthouse mobile score of at least 90 in each category on every page, including About with the live scene forced on; Total Blocking Time of at most 200 ms there; the size budgets in AC-43 and AC-46.
- Privacy: no cookies and no consent banner. The only browser storage is one localStorage entry, `theme`, written only when the visitor uses the theme switch; it never leaves the browser. No visitor data is collected beyond what Cloudflare Web Analytics processes. The scene stores nothing and makes no request to another site. Images and models of the owner follow "Personal images and models".
- Cost ceiling: 0 SEK a month for hosting, analytics and CI (free tiers; GitHub Actions runs free on standard runners for public repos). A custom domain, if chosen, is the only cost.
- Content language: English only.
- Development dependencies, approved by the owner on 2026-12-02: `astro`, `@astrojs/check`, `typescript` (held at 6.x, because `@astrojs/check` doesn't support 7 yet), `@playwright/test`, `@axe-core/playwright`, `@lhci/cli` and `pdfjs-dist` (the PDF text reader for AC-6).
- Runtime dependency, approved by the owner on 2026-12-04: `three` (three.js) at `^0.187.0`, which allows only 0.187.x fixes, because npm treats a new 0.x minor version as a breaking change. It is the site's first runtime dependency (code sent to visitors' browsers). What it's for: drawing the 3D scene with WebGL. Maintained: yes, 29 releases from 0.158.0 (2023-10-27) to 0.187.0 (2026-10-30), about one every five weeks. Licence: MIT. It is added in PR 3.
- Image processing (the portrait and the still images) uses `sharp`, which Astro already installs as its optional image library, and only through Astro's image pipeline: no script or test imports `sharp` directly, so there's no new dependency. The metadata check in AC-48 reads the files' bytes in plain Node.
- Waiting for the owner's approval: `@types/three` at `^0.187.0`, a development dependency. It holds the TypeScript type definitions for three.js (three.js ships none), comes from DefinitelyTyped, is MIT-licensed, and has a release for each three.js version. Without it, the strict type check (AC-2) can't check the scene, which would then have to be written in plain JavaScript and left out of the type check.
- Python 3 (standard library only) runs `tools/vasastan-map/` by hand on the owner's computer. It isn't a build dependency, and CI doesn't install it. The tool's `plot.js` imports Playwright from `@playwright/test`, which is already a development dependency.
- Any further dependency, for example a glTF optimizer for the 3D head, needs the owner's approval first.

## Files and licences

### Where things go
| What | Where | Committed |
| --- | --- | --- |
| Map tool: `process.py`, `madeup.py`, `geo.py`, `validate.py`, `synth.py`, `plot.js`, `choice.json`, the two Overpass queries, and a README rewritten for this repo | `tools/vasastan-map/` | Yes |
| The map file | `public/map/vasastan.json`, served at `/map/vasastan.json` | Yes, as a site asset (see the decision log) |
| The raw download (`export.json`, 18.9 MB, and `lm.json`) | `tools/vasastan-map/raw/` on the owner's computer; a backup stays on the design canvas | Never. PR 3 asks the owner to add this folder to `.gitignore` |
| Design canvas files: `RealVasastan.dc.html`, `art6.js`, `assemble.py` | Nowhere in the repo; the scene is ported from them | Never (they are canvas-only and contain stand-in text) |
| The ported scene: loader, scene module, worker | `src/scene/` | Yes |
| The ported smoke test | `tests/scene-smoke.spec.ts` | Yes |
| Still images, day and night | `src/assets/scene/`, optimized at build | Yes |
| Measured scene colours for the contrast check | `tests/fixtures/scene-extremes.json` | Yes |
| Portrait, 3D head, and their approval list | `src/assets/personal/` | Only processed files the owner approved (AC-48) |

### Licences
- three.js: MIT. The licence notice stays in the shipped bundle (AC-3).
- Map data: © OpenStreetMap contributors, under the Open Database License 1.0 (ODbL), a share-alike licence for databases. `vasastan.json` is a derivative database: one fictional street was added, and 18 real buildings were removed and 6 clipped to make room. It is offered under ODbL at `/map/vasastan.json` and keeps its own licence note. Every page that shows the scene or its still image shows the credit (AC-36).
- The site's own code and the map tool: written for this site. The repo has no licence file yet, so all rights are reserved by default (see Open questions). This doesn't change the map file's ODbL.
- The 3D head: under the chosen service's licence, which must allow the file in a public repo and on the site (AC-47).

## Delivery plan
Each pull request waits for the owner's merge before the next one starts.
1. PR 1: this SPEC, for approval before any code.
2. PR 2: the new content fields and the look, on a solid background in the palette: AC-4, AC-5, AC-6, AC-24 to AC-28, the content-schema edge case, and AC-48's rules and test (the portrait stays hidden until the owner adds the photo). Until PR 3, AC-3 holds in its old form (no JavaScript files at all).
3. PR 3: the scene, the still images, the pause button, the credit, the performance work, `tools/vasastan-map/`, the map file and the ported smoke test: AC-3, AC-12, AC-13, AC-15, AC-29 to AC-45 and AC-49. It also adds `three` and lists the scene in the README.
4. PR 4: the 3D head: AC-46, AC-47, AC-48 for the head, and AC-15 again with the head loading.

## Secrets and settings
Each secret and setting by name, what it is for and where it is set. Names only: secret values live only in the platform's secret store, never in this file, the README, code, the repo, a prompt or the chat.
- No secrets in this version.
- `PUBLIC_SITE_URL` (public setting): the site's final address, used for canonical links. Set in the hosting platform's build settings; on your own computer, in `.env.local`.
- `PUBLIC_CF_ANALYTICS_TOKEN` (public setting): the Cloudflare Web Analytics site token. It is visible in the page by design, so it is not a secret. Set in the hosting platform's build settings only; left unset locally and in CI, so no stats are sent from there.
- `CHROME_PATH` (optional local setting, not a secret): the path to a Chrome or Chromium binary for the tests, the PDF step and Lighthouse, on machines where Playwright can't install its own browser. Set in the shell; unset in CI.
- The 3D background adds no setting. `?scene=force` is part of the page address, not a setting.

## Proof of done
- Every acceptance criterion's check passes, with the commands and output in the pull request.
- The spec-reviewer subagent reports no correctness gaps.
- Any criterion that could not be verified is listed with the reason.
- Each pull request states that no text was copied from the design, and the spec-reviewer checks the diff for it.

## Open questions
- Hosting and domain: the site will be built in GitHub Actions and the finished files uploaded to Cloudflare (see the decision log). Still open: the address, which decides `PUBLIC_SITE_URL`, and the deploy workflow. That workflow needs a Cloudflare API token as a GitHub repository secret, so it comes in its own pull request, with a plan the owner approves first.
- Email alias: decided, but not created yet. The About page keeps a `[PLACEHOLDER]` email until it exists, so `npm run check:content` blocks release until then.
- Cloudflare account: accepted, but not created yet. Until it exists, `PUBLIC_CF_ANALYTICS_TOKEN` stays unset and the site sends no stats (AC-15).
- Required checks: when the CI workflow lands, add its jobs as required status checks to the `main` ruleset, so a failing check blocks the merge.
- CodeQL: default setup is on but has no languages yet, because the repo has no code. GitHub adds JavaScript/TypeScript and GitHub Actions by itself once the scaffold pull request merges, and drops any language whose scan fails. After that merge, the owner checks under Settings, Advanced Security, CodeQL analysis that both languages are listed and the first scan passed.
- The 3D head service: not chosen yet. Before PR 4, Claude presents two or three services with their licences and their terms on storing, training and deletion (AC-47).
- A licence for the repo's own code and the map tool: none yet, so all rights are reserved by default. The owner decides whether to add one; the map file stays ODbL either way.
- Proposed numbers to confirm in review: the low setting (900 trees, 40 vehicles, 90 pedestrians, pixel ratio 1.25), the budgets (350 KB for the scene, 150 KB per still image, 300 KB for the head) and the 200 ms limits in AC-39.
- AC-38 reads "lightest and darkest frames" per theme: day frames for the light theme, night frames for the dark theme. Checking each theme against both day and night frames would need almost solid glass.
- `@types/three` (see Constraints): approve it, or the scene is written in plain JavaScript outside the type check.
- AC-39 runs in Chrome's software renderer in CI. If that renderer, rather than the scene's code, makes the 200 ms task limit fail, Claude stops and reports the numbers instead of changing the check.
- The season of the still images: chosen when they are made in PR 3; the owner approves the two images in that pull request.
- `.gitignore`: PR 3 needs to add `tools/vasastan-map/raw/`, so a rebuilt download can't be committed by mistake. CLAUDE.md requires the owner's yes for that edit.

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
| Allow one small inline script for the theme switch (extended on 2026-12-04: About also gets the inline scene loader, and the scene ships script files) | A switch can't work without JavaScript; inlining it keeps zero script files and no extra request | No switch (device setting only); a CSS-only switch that forgets the choice on every page |
| Minimal, typographic style with system fonts (replaced on 2026-12-04 by the design's look; system fonts stay) | Owner's choice. System fonts need no third-party request and load instantly | Warm editorial style; web fonts |
| `CHROME_PATH` lets the tests, the PDF step and Lighthouse use an installed Chrome | Some machines, such as the Claude cloud container, can't download Playwright's browser; Lighthouse already reads this variable | A separate variable for each tool |
| AC-1 names the one-time browser install (`npx playwright install chromium`) | The build renders the PDF in Chromium, and `npm ci` doesn't download browsers. Downloading one on every install (a `postinstall` script) would add about 150 MB to each install and break installs where the download is blocked | A `postinstall` script that downloads Chromium |
| Build the site in GitHub Actions and upload the finished files to Cloudflare, instead of building on Cloudflare | Cloudflare's build image lists only 1 of the about 20 system libraries Chromium needs (checked against Cloudflare's docs on 2026-12-02) and documents no way to install more, so the PDF step would most likely fail there. GitHub Actions runs Chromium, as CI shows | Building on Cloudflare with libraries unpacked by hand; Cloudflare Browser Run (hosted Chrome: needs an API token and adds a second PDF engine); a PDF library with no browser (its own layout to maintain); no generated PDF |
| Privacy page text follows Cloudflare's current Web Analytics docs | Checked on 2026-12-02: the docs list the collected dimensions, say no cookies, localStorage or fingerprinting, and say full records are kept 7 days, then about 10% long-term | The first draft, which claimed totals only, IP-based country and no cross-site tracking without a source |
| Bring the design "Round 6 — Real Vasastan + my street" (canvas "PM Portfolio — Chosen Direction") into the site, decided 2026-12-04 | The owner's chosen direction after six design rounds | The earlier rounds; keeping the minimal style |
| The design's text is a stand-in; real content comes only from `profile.md` and `cv.md`, and new fields start as `[PLACEHOLDER]` | No made-up facts on a public page, same as before | Copying the design's text as a starting point |
| The Console palette in both themes, serif system fonts for headings, `system-ui` for body text, frosted-glass cards, AA in both themes | Owner's choice from the design; system fonts keep zero font downloads | Web fonts; solid cards only |
| About: hero with name, headline · location, the `summary` and one "Read my CV" button; `tagline` heading; bio; hidden-until-added portrait; three principles; roles and certifications as cards; Contact with a prominent email | Owner's choice | Hero tags; the design's "Now" and "Local time" cards; two hero buttons |
| CV keeps its content and gains `languages`; skills show as chips on screen and as plain lists in print and the PDF | Chips scan quickly on screen; plain lists read better on paper and in applicant tracking systems | Chips in print; dropping skill groups |
| Footer: © year and name, Privacy, "Back to top"; no Substack or Are.na | Owner's choice | The design's footer links |
| The live 3D scene ships in version 1, on About only; CV, privacy and 404 show the still image | The CV stays calm and printable; only one page carries the download and the mobile performance risk; About is long enough for the camera flight | The scene on every page; About and CV; no scene in version 1 |
| The still image shows the scene's opening view, in a day and a night version | It shows the live scene's first camera view, so the fade to the live scene stays in place; the hero sits on a calm background; the owner's face appears only in the live scene | The window view with the avatar; a still image per season (eight images) |
| Seasons follow the visitor's local date, with Christmas decorations from 1 December to 13 January | The design's rule; 13 January is Tjugondag Knut, when Swedish Christmas ends | A fixed season |
| Day and night follow the theme | One switch for the whole look, and it works with the saved `theme` and the device setting | A real sunset clock |
| The scene loads after the `load` event, only on capable devices; everyone else gets the still image | Reading comes first; slow devices and reduced-motion visitors aren't burdened | Loading the scene with the page; no fallback |
| A pause button, and the pause choice isn't remembered | WCAG 2.2.2 requires a way to pause moving content; the owner wants no new browser storage | Remembering the pause in localStorage; no pause button |
| Self-hosted files only, no third-party requests | Keeps AC-15 and the privacy promise; no CDN (content delivery network) can track visitors | Loading three.js from a CDN |
| The credit text and its two links; not shown in print or the PDF | ODbL requires attribution wherever the map is shown, and the derived map file must be offered; print and the PDF don't show the map | A credit on the privacy page only |
| Showing the real Vasastan is fine | Owner's choice | A made-up city |
| `three` ^0.187.0 as the first runtime dependency, approved 2026-12-04 | Draws the scene; MIT; maintained (a release about every five weeks); the current version keeps getting fixes. All 47 three.js parts the scene uses still exist in 0.187.0; its soft-shadow mode was removed and falls back to harder shadows | 0.158.0 as tested (released 2023-10-27, gets no fixes, and a later upgrade costs the same port); another 3D engine |
| Port the scene to 0.187, re-run the ported smoke test, and compare frames with 0.158.0 side by side | Lighting may shift a little between versions; the owner sees the difference before merging | Porting without a visual comparison |
| Build the geometry in a background thread and hand it over in small steps | Building everything at once freezes the page; pre-built geometry would be about 32 MB against the 0.4 MB map file | A pre-built geometry file; building everything on the page in one go |
| Python, standard library only, as a manual tool in `tools/vasastan-map/` | Rebuilds the map from a new OpenStreetMap download without adding a build dependency; the Overpass queries are run by hand, as their operators ask | Python in the build; rewriting the tool in Node |
| The processed map file is a site asset, not a data export (the owner's reading, which Claude agrees with) | It is the 0.4 MB file the site serves, and ODbL requires offering it. CLAUDE.md's "data exports" rule is about dumps like the 18.9 MB raw download, which stays out of git | Committing the raw download; not offering the map file |
| The design canvas files aren't committed | They are canvas-only and contain stand-in text; the scene is ported from them | Committing them as reference |
| The avatar is a 3D head from an online service, chosen by the owner on 2026-12-04 | The owner wants the most lifelike head. The trade-offs (detail lost at 50–130 px, file size, a third party, the licence) are contained by late loading, a size budget, the stand-in fallback and approval before any upload | A photo face on the figure (Claude's recommendation); an animated photo face; an illustrated likeness |
| The 3D head replaces only the round head; the body and typing stay | No body rig is needed, so the work and the file stay smaller | A fully rigged 3D figure |
| Rules for personal images and models: processed files only, no metadata, the owner approves the exact file, no upload before the owner approves the service | Photos are personal data, and this public repo keeps history for good | Committing originals; uploading first and checking terms later |
| AC-38 reads "the lightest and darkest frames" per theme | The scene is in day mode only in the light theme and in night mode only in the dark theme | Checking each theme against day and night frames (would need almost solid glass) |
| Lighthouse and the scene tests use `?scene=force`, launch Chrome with `--enable-unsafe-swiftshader`, and check the `scene-first-frame` mark | Their browser has no graphics card, so without these they could see only the still image and pass without testing the scene | Trusting the still-image score |
| The capability rule also rejects software renderers by name | Measured on 2026-12-04: headless Chrome 158 runs WebGL 2 on SwiftShader without reporting a performance caveat, so the caveat alone would run the full scene on a processor | The performance caveat alone |
| The scene loader is inline and uses a dynamic import | No `<script src>` element is added, so AC-15's and AC-16's script checks stay unchanged | A loader script file |
| The scene draws no design text; the whiteboard is drawn without words until the owner supplies some | Every word in the design is a stand-in | Porting the whiteboard words |
| AC-38 measures the lightest and darkest colours across sampled frames, not two whole frames | A frame that is dark on average can still have a bright lamp behind the hero; measuring colours per pixel catches that, and the fingerprint keeps the measurement from going stale | Two frames picked by average brightness, stored as images |
| AC-3, AC-4, AC-5, AC-6, AC-12, AC-13 and AC-15 rewritten (AC-4 keeps "exactly one link of each kind"; AC-5 and AC-6 check more than before); a note added to AC-10; AC-24 to AC-49 added (2026-12-04) | The scene ships scripts and new content arrives; each rewritten check changes in the pull request that delivers it | Keeping the old criteria and adding exceptions |
