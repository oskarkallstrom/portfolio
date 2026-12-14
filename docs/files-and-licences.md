# Files and licences: Portfolio site, version 1

Where each kind of file goes and whether it is committed, and the licences of what the site uses. An AC number names an acceptance criterion in SPEC.md, "the decision log" is DECISIONS.md, and PR 1 to PR 7 (PR 3 in four parts, 3a to 3d) are the steps in PLAN.md, and a higher number, such as PR 33, is a pull request on GitHub. This was a section of SPEC.md until 2026-12-14.

## Where things go
| What | Where | Committed |
| --- | --- | --- |
| Map tool: `process.py`, `madeup.py`, `geo.py`, `validate.py`, `synth.py`, `plot.js`, `choice.json`, the two Overpass queries, and a README rewritten for this repo | `tools/vasastan-map/` | Yes |
| The map file | `public/map/vasastan.json`, served at `/map/vasastan.json` | Yes, as a site asset (see the decision log) |
| The raw download (`export.json`, 18.9 MB, and `lm.json`) | `tools/vasastan-map/raw/` on the owner's computer; the owner keeps a backup outside the repo | Never. `.gitignore` keeps this folder out (added in PR 3a) |
| Design canvas files: `RealVasastan.dc.html`, `art6.js`, `assemble.py` | Nowhere in the repo; the scene is ported from them | Never (they are canvas-only and contain stand-in text) |
| The ported scene: loader, scene module, worker | `src/scene/` | Yes |
| The ported smoke test | `tests/scene-smoke.spec.ts` | Yes |
| Still images, day and night in three shapes: the WebP sources rendered by `scripts/scene-still.mjs` (`npm run scene:still`) | `src/assets/scene/`, turned into AVIF and WebP at build | Yes |
| Measured scene colours for the contrast check, made by `scripts/scene-colours.mjs` (`npm run scene:colours`) | `tests/fixtures/scene-colours.json` | Yes |
| Each build's note of what its still image was built from, and the Astro and sharp versions that filled Astro's image cache (AC-38) | `node_modules/.astro/scene-still/` | Never (inside `node_modules/`) |
| Fingerprints of the design's stand-in text (never the text itself) | `tests/fixtures/design-text.json` | Yes |
| Portrait, head model, and their approval list | `src/assets/personal/` | Only processed files the owner approved (AC-48) |
| The owner's photo, the Nano Banana image, Meshy's download, and the script that processes the model | Outside the repo folder; the owner keeps the originals | Never |
| The personal-image checker (fingerprints, metadata, size; plain Node) | `scripts/personal-images.mjs` | Yes |
| Made-up test files for that checker (no photo of anyone), and the script that makes them | `tests/fixtures/personal-images/` | Yes |
| The script that makes the design-text fingerprints | `scripts/design-text.mjs` | Yes |
| The classification of the design's text (names, generic words) the fingerprints are made from | Outside the repo, next to the canvas file | Never (it holds design text) |
| The deploy workflow | `.github/workflows/deploy.yml` | Yes |
| The Worker's settings (name, the `dist/` folder, the 404 page, trailing slashes, previews) | `wrangler.jsonc` | Yes |
| `wrangler` with its own lockfile, and the check that the workflow runs on each deployed address | `tools/deploy/` | Yes (`tools/deploy/node_modules/` never) |

## Licences
- three.js: MIT. The licence notice stays in the shipped bundle (AC-3).
- The LinkedIn and GitHub logos on About's buttons: the shapes come from Simple Icons, under CC0 1.0 (GitHub from version 16.40.0; LinkedIn from version 13.0.0; version 16.40.0 no longer has it). The marks are LinkedIn's and GitHub's trademarks, used only to link to the owner's profiles, unaltered, in black (white in the dark theme), the plain colour both brands offer, and 22 px tall, above LinkedIn's minimum of 21 px on screen. Copied into the page as inline SVG; no package is added.
- Map data: © OpenStreetMap contributors, under the Open Database License 1.0 (ODbL), a share-alike licence for databases. `vasastan.json` is a derivative database: one fictional street was added, and 18 real buildings were removed and 6 clipped to make room. It is offered under ODbL at `/map/vasastan.json` and keeps its own licence note. Every page that shows the scene or its still image shows the credit (AC-36).
- The portrait (`src/assets/personal/portrait.jpg`): a photo of the owner, taken by someone else, which the owner chose to publish on 2026-12-10. The person who holds its rights confirmed to the owner that it may be used (the owner reported this on 2026-12-10). A credit, if wanted, goes in `portrait.caption`. No licence to reuse it is given.
- The site's own code and the map tool: written for this site. The repo has no licence, so all rights are reserved, as the owner chose on 2026-12-11 (see the Decision log). GitHub's terms let others view the public repo and fork it on GitHub, nothing more. The MIT licence added that morning (PR 33, commit `ed669cf`) was removed the same day; copies taken from that commit may keep its MIT terms. This doesn't change the map file's ODbL.
- The head model: made by the owner with Meshy's image-to-3D on Meshy's free plan, from an image the owner made with Google's Nano Banana from their own photo. Meshy licenses free-plan models under Creative Commons Attribution 4.0 (CC BY 4.0), which asks for a credit, a link to the licence and a note of the changes, so About shows "Head model created with Meshy, cut at the neck, reduced and coloured · CC BY 4.0", with "CC BY 4.0" linked to the licence (AC-36). Anyone may reuse the model file under the same licence; it covers the model, not the owner's likeness. Google claims no ownership of images made with its services, and the image isn't committed.

