# Vasastan map tool

Rebuilds `public/map/vasastan.json`, the map file behind the 3D background on the About page, from a new OpenStreetMap download. It's a manual tool: you run it by hand on your own computer. The site's build and CI never run it (SPEC.md, AC-45).

It needs Python 3 and nothing else: the scripts use only Python's standard library. `plot.js` needs Node and this repo's development dependencies (`npm ci`).

## Licence

- **Map data:** © OpenStreetMap contributors, under the Open Database License 1.0 (ODbL). `public/map/vasastan.json` is a derivative database: it adds one fictional street, and removes 18 real buildings and clips 6 to make room. The site offers it under ODbL at `/map/vasastan.json`, and its `note` field carries the licence notice. Wherever the map is shown, the site shows the credit (SPEC.md, "The 3D background").
- **The scripts:** written for this site, under the MIT License in the repo's [LICENSE](../../LICENSE). That doesn't change the map file's ODbL.

## What's here

| Path | What it is |
| --- | --- |
| `process.py` | Turns the raw download into the map file |
| `madeup.py` | Cuts the fictional street into the map and adds its buildings and the house. It reads `choice.json` |
| `geo.py` | Projection, simplification and clipping helpers |
| `choice.json` | Where the fictional street and the house go |
| `validate.py` | Checks that a download is a real Overpass reply, not an error page |
| `synth.py` | Writes a small made-up map for quick tests |
| `plot.js` | Draws a map file top-down to a PNG, to check it by eye |
| `queries/vasastan.overpassql` | The query for the map data (`raw/export.json`) |
| `queries/landmarks.overpassql` | The query for the landmark points (`raw/lm.json`) |
| `raw/` | The raw download. Never committed: `.gitignore` keeps it out of git. Keep your own backup outside the repo |

## Rebuild the map from new OpenStreetMap data

Run the queries by hand: don't script calls to the public Overpass servers, as their operators ask. Run the commands below from this folder.

1. Open https://overpass-turbo.eu, paste `queries/vasastan.overpassql` and click Run. The map preview may freeze the tab; choose Wait. When the Data tab fills, use Export → raw OSM data and save the file as `raw/export.json`.
2. Do the same with `queries/landmarks.overpassql`, and save it as `raw/lm.json`.
3. Check the download:

   ```bash
   python3 -I validate.py raw/export.json
   ```

4. Build the map file:

   ```bash
   python3 -I process.py raw ../../public/map/vasastan.json
   ```

   `process.py` reads every `.json` and `.txt` file in `raw/` (except `lm.json`) that holds an Overpass reply, and merges them by element, so a download in several parts also works. Keep only the download in `raw/` as Overpass replies: any other reply saved there is merged in too. It takes a few seconds. With the download from 2026-12-04, it rebuilds the committed file byte for byte; `git status` then shows no change.

5. Look at the map (the PNG goes in `raw/`, so it can't be committed by mistake):

   ```bash
   node plot.js ../../public/map/vasastan.json raw/plot.png -1138 -1003 1138 1003 0.5
   ```

6. Print the new file's SHA-256 fingerprint (on a Mac):

   ```bash
   shasum -a 256 ../../public/map/vasastan.json
   ```

A changed map file changes the scene, so it goes in a pull request of its own: the owner approves the new fingerprint, it replaces the one in SPEC.md (AC-36), the scene's colours are measured again (AC-38), and `npm test` must pass.

## Move or change the fictional street

Coordinates are local metres around 59.345 N 18.048 E: x points east and z points south.

`choice.json` holds:

- `a`, `b`: the street's centreline ends. It now runs in the block between Gästrikegatan and Sigtunagatan, from the Odengatan facade line to Karlbergsvägen.
- `extend`: metres past `a` and `b`, so the street meets the cross streets' centrelines.
- `lot_extra`: extra lot length past `b`, per side. Karlbergsvägen meets the block at an angle.
- `house_side`: which side the house stands on (1 or -1).
- `house_at`: the house centre's distance along the street from `a`, in metres.

Constants in `madeup.py`:

- street width: 18 m
- lot depth: 13 m
- house: 24 m wide, 6 storeys, with the window on storey 4

Real buildings that overlap the street are clipped on both sides; buildings that sit fully inside it are removed.

To pick a new spot, print the blocks between Gästrikegatan and Hälsingegatan:

```bash
python3 -I process.py raw raw/inspect.json inspect
```

Then edit `choice.json`, rebuild the map and check it as above.

## Map file format (`vasastan.json`, version 1)

- `v`: the format version (1).
- `note`: the licence and projection notice. Keep it.
- `o`: the projection origin.
- `ext`: the bounds `[xmin, zmin, xmax, zmax]`.
- `sw`: street widths by class.
- `b`: buildings, each `[height, min_height, flags, street_edges, outer_ring, holes?]`.
  - flags: 1 church, 2 fictional, 8 flat roof, 16 dome, 32 cone
  - `street_edges`: a bitmask of the outer ring's edges that face a street
  - rings: flat `[x, z, x, z, ...]`
- `s`: streets, each `[name, class, polyline]`.
- `g`: greens, each `[kind, ring, holes?]`.
- `w`: water, each `[is_line, width, ring_or_line]`.
- `p`: paved areas (rings).
- `lm`: landmark points by name. `crane` is made up.
- `mu`: the fictional street's numbers.
- `house`: the house's centre, street-facing normal, width, depth, storeys and window storey.
