# Socket Designer

A CAD workbench that fits a pipe socket into a formed sheet-metal panel. You pick a panel hole and a tube; it builds a smooth, open adapter between them, keeps the mesh connectivity fixed while you edit, and lets the panel flex while a ring further down the tube stays exactly where it was.

Dimensions and thresholds are software test targets. Nothing here is a strength, pressure, safety or manufacturing claim.

## Run it

Needs Node 20 or newer (built and tested on 22.24.0) and a browser with WebGL 2. The editor works straight from this folder, offline, with nothing to install:

```
npm start                    # then open http://127.0.0.1:5173/app/
npm start -- --port 8080     # another port
```

There is also a single-file version, `socket-designer.html`, that runs from a double-click with no server. Build it with `npm ci && npm run single`; it lands in `dist/`.

Three.js 0.188.0 is included in `vendor/three` with its licence. Opening `app/index.html` as a file does not work, because browsers block ES modules there.

## Check it

```
npm test                     # unit and regression tests
npm run verify               # independent verification of all fixtures, about 2.5 min on 4 cores
npm run verify -- --quick    # shorter sweeps
npm run verify -- --case=oblique
npm run verify:transfer      # any pair: node verify/transfer.js panel.json tube.json
npm run bench                # cold build, 300 warm edits
npm run test:browser         # drives the editor in Chrome; needs `npm ci` first, and Chrome (CHROME_PATH to choose one)
npm run fixtures             # regenerate every fixture from code
node examples/headless.js    # build, save and reload a snapshot without a browser
```

`verify`, `transfer` and `bench` need no packages. `npm ci` installs the two pinned ones: `three` (only to refresh `vendor/` with `npm run vendor`) and `playwright-core` (only for the browser test). Each failure prints a one-line `node verify/repro.js '…'` command. Findings and numbers are in [RESULTS.md](RESULTS.md).

## Use the core on its own

```js
import { readFileSync } from 'node:fs';
import { build, openSession, importPart, toSnapshot } from './src/core/index.js';

const read = (f) => importPart(readFileSync(f, 'utf8'));
const fixture = { panel: read('fixtures/round.panel.json'), tube: read('fixtures/round.tube.json') };

const result = build({ sideBias: 3, tiltDeg: 5 }, fixture);   // omitted values come from the fixture
if (result.mesh) console.log(result.diagnostics.values, toSnapshot(result));
else console.log(result.status, result.reasons);

const session = openSession(fixture);                          // for interactive edits
session.edit({ flex: { amplitude: 2 } });                      // same triangles, new positions
session.rebind({ sampling: 2 }, 'finer mesh');                 // connectivity changes only here
```

The full interface, file formats, units and reason codes are in [docs/CONTRACT.md](docs/CONTRACT.md).

### What the result status means

| status | meaning |
|---|---|
| `ok` | every check ran and passed |
| `unverified` | quick check while dragging; self-intersection and solid wall were not checked |
| `infeasible` | valid input, but this request cannot be met. The reason names the limit and the witness vertex IDs |
| `numerical_failure` | a solver or a coordinate failed; this does not prove the request impossible |
| `rejected` | the input itself is wrong: units, winding, hidden lid, damaged topology |

Values are never clamped. After a failure the editor keeps showing the last valid mesh and says so.

## How the shape is made

1. **Check the parts.** Units, winding, facing, topology, declared boundaries, hidden sheets. Repairs happen only if the request allows them, and are listed.
2. **Match the loops.** Both loops are cut at their seam markers. An arc-length map is compared with a monotone match that minimises heading, position and stretch distortion. The better one is frozen.
3. **Bind.** Twelve fillet rings keep the panel's sample count; loops with intermediate counts (47 → 53 → 58 → 64) sit on the flat part of the wall; the rest use the tube's count. Panel and tube vertices keep their IDs and are shared, not copied.
4. **Generate.** Each column is a true circular fillet, square to the hole edge, then a cubic that arrives along the tube's own tangent.
5. **Flex and blend.** The hole moves as a rigid piece, the dimple rides along undeformed, the perimeter does not move. The tube absorbs the motion along `1 − S((s/blend)^p)` and is copied unchanged from the end of the blend on.
6. **Measure again.** Achieved values are read from the output triangles.

`length` is the depth from the hole plane to the tube mount, `width` the lateral size of the mount ring, `side bias` and `tilt` its offset and angle. The hole itself belongs to the panel and is never resized.

## Review sequence

Click **Guided review** in the editor for six short steps: the part, the open passage, 47 samples meeting 64, a flexed panel, a request that cannot work, and a blocked tube that looks fine from outside.

## Folder

```
src/core/      numerical core, no DOM, no renderer
app/           editor (Three.js)            server.js   local static server
fixtures/      generators and their output; negative/ holds the damaged inputs
presets/       two saved presets            examples/   request, snapshot, headless script
verify/        independent measurements (measure.js imports nothing from src/), sweeps, transfer, bench, browser test
tests/         unit and regression tests    results/    reports of the delivered run
docs/          brief, contract, evidence
```

## Known limits

- One hole and one tube. A branching manifold is outside this deliverable.
- The self-intersection test does not detect triangles that overlap exactly in one plane.
- The solid wall is a constant offset to the back of the lining. It is reported separately and refused when thicker than a bend allows.
- Sweeps are samples, not proofs between samples. RESULTS.md marks which statements are exact.
