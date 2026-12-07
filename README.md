# DINA: what can you build on a plot in Bangkok?

Draw a plot on the map and pick a building type. DINA shows the rules that apply, the 3D space the rules leave, and building designs that fit, each with a pass/fail checklist. English and Thai.

**Live:** https://gm-assessment.pages.dev (no sign-in)  
**How it works, in pictures:** https://gm-assessment.pages.dev/docs/

## Try it in two minutes
1. Open the live link and choose **Explore a sample**. The tour has six stops.
2. Drag a corner of the plot, or change the road width. Everything recalculates in the page.
3. In **Your proposal**, open **Try another shape** to see the other designs and their checks.

## Run it
Node 24.

```sh
npm ci
npm run dev        # local server
npm test           # 644 tests
npm run typecheck
npm run build      # static site in dist/
```

## How it works
| Folder | What it does |
|---|---|
| `src/engine/rules/` | Zones and legal rules as data, each with its source |
| `src/engine/geo/` | Map points to metres; cuts and measures shapes |
| `src/engine/envelope.js` | The allowed space: each plot side loses its own setback, per height band; the road rule cuts the top |
| `src/engine/designs/` | Generates the designs; `check.js` is separate code that measures each design against each rule |
| `src/engine/layout/` | Room-by-room floor plans and room edits |
| `src/worker/` | Runs the engine off the main thread |
| `src/scene/` | MapLibre map and three.js 3D layer |
| `src/ui/`, `src/state/` | Screens, languages, and the project state kept in the link |
| `test/` | Unit, property, fuzz and speed tests |

There is no server, account or API key. The site is static files on Cloudflare Pages.

## Rules and data
- **Rules:** Bangkok plan B.E. 2556 (zone ย.10 in depth), Ministerial Regulation 33, Bangkok building ordinance B.E. 2544.
- **Map, buildings, roads:** © OpenStreetMap contributors, tiles by OpenFreeMap. Where the data has no building height, the height is an estimate.
- **Zone and road class:** Bangkok city GIS, asked live and never stored here.
- **Satellite:** EOxCloudless by EOX (non-commercial licence).
- **Libraries:** see `licences.json`.

## Known limits
- A first check, not legal advice. An architect and the district office must confirm it.
- It uses the 2013 city plan (B.E. 2556). The next plan is not in force.
- Road widths are not in open data, so you type the width.
- Parking above ground is not modelled.
- Browser-tested in Chromium only.
