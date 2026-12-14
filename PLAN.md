# Plan: Portfolio site

Each step is one pull request. A step waits for the owner's merge before the next one starts. A new chat takes the first step that isn't merged yet and works on that step's branch.

Steps are ordered, not scheduled: no dates and no timetable.

Rules for every step:
- The pull request names the criteria it covers.
- For a new criterion, write its named check first and see it fail, then write the code.
- One topic per pull request. Work that belongs to another step waits for that step.
- When a step is merged, set its status to merged in the next pull request.

## Version 1: About and CV
This was the delivery plan in SPEC.md until 2026-12-14. Every step in it is merged, and version 1 was released on 2026-12-11 (see DECISIONS.md).

Each pull request waits for the owner's merge before the next one starts. The steps from 3b on name their branch, as the owner decided on 2026-12-08: a new chat takes the first step that isn't merged yet and works on that step's branch.
1. PR 1: the spec (SPEC.md), for approval before any code.
2. PR 2: the new content fields and the look, on a solid background in the palette: AC-4, AC-5, AC-6, AC-24 to AC-28, AC-50, the content-schema edge case, the smart-punctuation edge case, and AC-48's rules and test (the portrait stays hidden until the owner adds the photo). Until PR 3d, AC-3 holds in its old form (no JavaScript files at all).
3. PR 3: the scene, the still images, the pause button, the credit, the performance work, `tools/vasastan-map/`, the map file and the ported smoke test: AC-3, AC-12, AC-13, AC-15, AC-29 to AC-45, AC-49, and the scene's edge-case checks (including "scene runs when browser storage is blocked"). It also adds `three` and lists the scene in the README. It is delivered as four pull requests, each merged before the next starts; "PR 3" elsewhere in the spec (SPEC.md, DECISIONS.md and docs/) means all four:
   - 3a, the map tool and the map file: `tools/vasastan-map/`, `public/map/vasastan.json` and the `.gitignore` line for `tools/vasastan-map/raw/`: AC-45. Visitors see no change.
   - 3b (`claude/scene-engine`), the scene engine, not yet on any page: `three` and `@types/three`, the scene ported to three.js 0.187 in `src/scene/` with the background-thread build, the detail settings and the frame cap, the ported smoke test, and the side-by-side frames from 0.158.0 and 0.187: AC-49 and the `scene-smoke` parts of AC-35, AC-40 and AC-42. No page imports the scene yet, so AC-3 holds in its old form.
   - 3c (`claude/still-images`), the still images and the credit, on every page (About shows the still image until 3d): AC-31, AC-36, and the still-image parts of AC-37, AC-38 (on every page, About included: About shows the still image until 3d, and afterwards whenever the live scene doesn't run, so 3c adds About to AC-38's still-image sentence, as the owner approved on 2026-12-07) and AC-43.
   - Deploy (`claude/deploy`), not part of PR 3: inserted by the owner on 2026-12-08, to merge before 3d. GitHub Actions builds the site and uploads it to Cloudflare Workers: a preview for each pull request and the real site from `main`, AC-51, and the hosting part of AC-17. 3d then takes `main` in and uses its preview for AC-44 on the owner's phone and for the Lighthouse run of option C.
   - 3d (`claude/live-scene`), the live scene on About: the loader, the capability rule, the pause button, the fallbacks and the performance work: AC-3, AC-12, AC-13, AC-15, AC-29, AC-30, AC-32 to AC-34, AC-39, AC-41, AC-44, the browser parts of AC-35, AC-40 and AC-42, the live-scene parts of AC-37, AC-38 and AC-43, the scene's edge-case checks, and the scene in the README.
4. PR 4 (`claude/photo-face`; the branch keeps the name it got for the face photo): the owner's head model: AC-46; AC-48 for a model (its limits, and the checks for extra `.glb` chunks, data after the stated length, bytes after the last chunk, a chunk that runs past the stated length, unused bytes, extensions such as glTF XMP data, names, `asset` fields, fields, attribute names and values glTF doesn't define where they are, keys written twice and buffers in separate files, each with a made-up test file); the head model's credit in AC-36; and AC-15, AC-29 and AC-38 again with the head model in place (AC-38 measured with the head model shown at every scroll position from 0.4 on). It also updates the code comments that still name the 3D head or the face photo (`src/scene/textures.ts`, `tests/privacy.spec.ts`, `scripts/scene-colours.mjs`, `scripts/personal-images.mjs`).
5. PR 5 (`claude/figure-in-view`), added on 2026-12-10 after PR 4 showed the head behind the Contact card at the end of About: the empty band and the camera's end view, AC-52 (with its check on the owner's phone), and AC-38 again (measured with the new end view). The still images don't change: the opening view is the same.
6. PR 6 (`claude/about-copy`), added on 2026-12-10 at the owner's request, after they read About's text: the new bio, their own email, five more certifications shown on the CV only, the About heading with a drop cap, three key skills in place of the tagline and the principles, the raised buttons with the logos in their brands' colours, and the owner's portrait with its layout: AC-4, AC-6, AC-24 and AC-25 rewritten, AC-48 for the portrait, the email and key-skills edge cases, and AC-53.
7. PR 7 (`claude/cv-grouping`), added on 2026-12-10 at the owner's request, after PR 6 (`claude/about-copy`, About's text and buttons): each role's bullets on the CV grouped under area names, with the role's intro line in its own field, and the skills regrouped on 2026-12-10 into the owner's three groups and the fourth Claude drafted, which the owner kept (no criterion changes: AC-5, AC-6 and AC-28 check whatever groups `cv.md` holds): AC-5 and AC-6 rewritten and the edge case for a role's bullets.

## Workflow standards
From the owner's workflow standards of 2026-12-11. Housekeeping: no step covers an acceptance criterion.

| Step | Branch | What it delivers | Criteria it covers | Status |
| --- | --- | --- | --- | --- |
| 1 | `claude/lint-setup` | ESLint and Prettier, the `lint` and `format` scripts, and a Lint job in CI that also warns when SPEC.md is over its word limit (pull request 46) | None | merged |
| 2 | `claude/format-pass` | Prettier's layout on every file it covers, the scene's colours measured again, and `npm run format:check` in the Lint job (pull request 47) | None | merged |
| 3 | `claude/spec-split` | SPEC.md under its word limit: the decision log in DECISIONS.md, the delivery plan in PLAN.md and design detail in docs/ | None | merged |
| 4 | `claude/claude-files` | The Claude files, from the owner's standards: the SessionStart and Stop hooks (`.claude/settings.json`, `.claude/hooks/`), `REVIEW.md`, CLAUDE.md's lines on the spec reviewer, delivery, hand-over and commands, and the repo's own `.claude/agents/spec-reviewer.md` deleted for the `oskar` plugin's. Also left for this step: the README's two notes on when to run `npm run format` (commit `833aa9b` on `claude/format-pass`; that branch is deleted once the commit is picked) | None | in review |
