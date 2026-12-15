# 3D street study

A 3D model of a real street junction, built in the browser from open data and shaped by
looking at the place in Street View.

The main site is the junction of Dizengoff Street and King George Street in Tel Aviv, next
to Dizengoff Center. Google's photorealistic 3D tiles do not cover Israel, so the model is
built from scratch: surveyed building outlines and heights, the city's tree and street-light
registers, kerbs traced from the municipal aerial photo, and the slope of the ground.

**Live model:** <https://ziv.github.io/surrender/>

## What is in the model

Only things that belong to the city. There are no cars, people or anything else that moves.

- **Buildings** on their surveyed footprints and heights. The buildings around the junction
  have hand-written facade descriptions (windows, balconies, shopfronts, materials) so that
  their outline matches the photos instead of being a plain box.
- **Street level:** carriageway, raised pavements with kerbstones, zebra crossings, lane
  markings, traffic signals, bollards, bus shelters.
- **Signs and street furniture:** street-name plates at the corners, no-entry and
  no-turn signs, bus-stop flags, benches, bins, bicycle stands, hydrants, recycling bins,
  a notice board, painted bays for shared scooters.
- **On the walls:** air-conditioner units on their brackets, louvred and roller shutters,
  window grilles and guard rails, and signs that stick out over the pavement.
- **Ground floors:** separate shops with their own fascia, glazing, door and awning; front
  doors with garden gateways; the numbered gates of Dizengoff Center.
- **Shop signs** with the shop's name in plain lettering and the sign's colours. Logos are
  not reproduced.
- **Trees and street lights** at their registered positions, with crown sizes from the
  city's canopy survey.
- **Surfaces:** pavements in four paving patterns (herringbone, staggered bond, small
  squares, large slabs), asphalt with cracks, worn areas and repair patches along the
  roads, and plaster that is streaked and, on some of the older buildings, peeling.
- **Light:** the sun stands where it really is for the date and time chosen in the panel.
  After dark the street lamps light the ground around them, some windows and most shop
  windows are lit, and the shop signs glow.
- **Terrain:** the ground is not flat. Streets climb along their length and stay level from
  kerb to kerb; every building stands level on its own floor height.

## Run it

You need Node.js (only to install three.js) and Python 3 (standard library only).

```bash
npm install
```

```bash
npm start
```

Then open <http://localhost:5173>. Drag to orbit, scroll to zoom, right-drag to pan. The
panel lists camera views; the street-level ones stand where the Street View photos used to
study the buildings were taken.

Address options:

| Option | Meaning |
| --- | --- |
| `?site=weizmann` | Load another site from `sites/` (default: `junction`) |
| `?view=plan` | Start at a named view from the site's `site.json` |
| `?time=21:30` | Start at this time of day (on the clock at the site) |
| `?date=2026-06-21` | Start on this date; it sets how high the sun climbs and when it sets |
| `?ui=0` | Hide the panel |

## Export

The **Export** buttons in the panel save the model as glTF (`.glb` or `.gltf`). Every
building, tree and light is its own named object, with its source and, for buildings, its
floor level above sea level. Units are metres; +X is east, +Y is up, −Z is north, measured
from the site origin.

The file holds the model as it is by day, whatever time the viewer is set to. The parts
that shine at night keep their own material names (`lamp`, `glassLit_1` … `glassLit_4`,
`storefrontLit_1` …), so they can be lit again in another program.

From the browser console:

```js
await street3d.exportGLTF(true)   // ArrayBuffer of the .glb, without saving a file
street3d.setView('plan')          // jump to a named view
street3d.setTime('21:30')         // light for a time of day, and optionally a date: ('07:00', '2026-12-21')
street3d.ground(30, -8)           // ground height at 30 m east, 8 m south of the origin
```

## How a site is built

```
open data  ──►  tools/*.py  ──►  sites/<name>/scene.json  ──►  browser (three.js)
                    ▲                                               ▲
     site.json (what to build, hand-surveyed details)     specs.json (how buildings look)
```

1. **Raw data** is saved under `sites/<name>/` (see [Data sources](#data-sources)).
2. **`tools/terrain.py`** turns the city's topographic map and the building survey into a
   grid of ground heights, `terrain.json`.
3. **`tools/build_scene.py`** projects everything to local metres around the site origin,
   works out where the carriageway ends and the pavement begins, grades the streets into
   the terrain, places trees, lights, signs and street furniture, and writes `scene.json`.
4. **The viewer** (`src/`) generates all geometry from `scene.json` when the page loads.
   Nothing is modelled by hand in a 3D editor and there are no photo textures.
5. **Looking and correcting.** Each street-level view sits at a Street View position. The
   model is compared with the photo from the same spot and the specs are corrected until
   the outlines agree.

To rebuild the junction after changing its data or settings:

```bash
npm run terrain:junction
```

```bash
npm run build:junction
```

The first command is only needed when the terrain inputs change.

## Repository layout

| Path | What it is |
| --- | --- |
| `index.html`, `src/` | The viewer: `building.js` (facades), `shopfront.js` (shops and entrances at street level), `fittings.js` (air conditioners, grilles, shutters), `ground.js` (streets), `props.js` (trees, lights, signals), `furniture.js` (street furniture, sign posts, shop signs), `signs.js` (sign faces), `terrain.js` (ground heights), `materials.js` (surfaces, drawn in code), `sun.js` and `lighting.js` (sun position, sky, night mode), `export.js` (glTF) |
| `tools/terrain.py` | Ground heights from the city's open data |
| `tools/build_scene.py` | Raw data to `scene.json`; uses `surface.py` (kerb lines), `grade.py` (street grading, floor levels) and `furniture.py` (signs, street furniture, shop names) |
| `tools/serve.py` | Local web server that never lets the browser cache |
| `tools/build_site.sh` | Assembles the folder that is published |
| `sites/<name>/site.json` | Origin, radius, camera views, and what was surveyed by hand: junction kerb outline, crossings, lane markings, benches, bins, shop names |
| `sites/<name>/specs.json` | Per-building appearance, keyed by building id |
| `sites/<name>/scenery.js` | Things only that place has |
| `sites/<name>/scene.json`, `terrain.json` | Generated; committed so the page works without a build |
| `sites/<name>/osm_raw.json`, `city/` | The raw open data |

`sites/weizmann` is a small first test site built from OpenStreetMap alone; it has no kerb
lines and no terrain.

## Data sources

| Data | Source |
| --- | --- |
| Roads, crossings, signal positions | [OpenStreetMap](https://www.openstreetmap.org/) |
| Building footprints, heights, floors, open ground floors | Tel Aviv-Yafo Municipality GIS, building survey |
| Trees, tree canopies, street lights, bus shelters | Tel Aviv-Yafo Municipality GIS |
| Hydrants, recycling bins, notice boards, scooter bays, bus stops, loading-zone signs | Tel Aviv-Yafo Municipality GIS |
| Street names, one-way streets, turn restrictions, bicycle stands, shop names, the Center's gates | [OpenStreetMap](https://www.openstreetmap.org/) |
| Benches, bins, direction signs, shop sign colours | Observed in Google Street View; the city publishes no layer for them |
| Kerbs, crossings and lane markings at the junction | Measured by hand on the municipality's 2023 aerial photo |
| Ground heights | Municipality topographic map for the shape, building base elevations for the values |
| Facade details | Observed in Google Street View and written down as specs |

Aerial photos and Street View were only looked at and measured. No imagery is stored in
this repository or used as a texture.

## Accuracy

This is a study model, not a survey.

- Building outlines and heights come from surveyed data. Facade details are approximations
  of what the photos show, and buildings away from the junction get generic facades.
- Positions measured on the aerial photo are good to about a metre.
- Ground heights are estimated, not measured: they agree with the surveyed building bases
  to about a metre and are smoothed over 5 m, so there are no retaining walls or steps.
- Beyond roughly 40 m from the junction, road widths and lane markings are estimated from
  the road class.

## Deployment

`.github/workflows/pages.yml` publishes the viewer to GitHub Pages on every push to `main`.
The repository's Pages source must be set to "GitHub Actions". To build the same folder
locally:

```bash
npm run build:site
```

## License

The code is released under the [MIT License](LICENSE).

The data under `sites/` is not covered by that license and keeps the terms of its sources:

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
  available under the Open Database License (ODbL).
- Building, tree, street-light and elevation data from the
  [Tel Aviv-Yafo Municipality](https://opendata.tel-aviv.gov.il/), used under the
  municipality's open-data terms.

[three.js](https://threejs.org/) is used under the MIT License.
