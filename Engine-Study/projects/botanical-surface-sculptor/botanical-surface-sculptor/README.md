# Botanical Surface Sculptor

A 3D editor for shaping a leaf: a smooth blade, a branching vein network, and hand-painted relief that stays in place when the blade is widened or curled. Everything runs on your computer, offline.

![The editor](docs/images/editor.png)

## Open it

**No setup:** double-click `dist/botanical-surface-sculptor.html`. It is one self-contained file. It needs a browser with WebGL 2; it was tested in Chrome 159.

**From source** (Node 20 or newer; checked with 22.24.0). The editor and core need no install, because Three.js is in `vendor/`:

```
npm start            # then open http://localhost:5173/
```

`npm start -- --port 8080` uses another port. For the browser check and for rebuilding the single file, install the pinned tools once:

```
npm ci
npx playwright install chromium
npm run bundle       # rewrites dist/
```

| Pinned package | Version | Used for |
|---|---|---|
| three | 0.188.0 | drawing (vendored) |
| esbuild | 0.28.2 | `npm run bundle` only |
| playwright | 1.63.0 | `npm run check:browser` only |

## A five-minute tour

1. Press **Widen and curl**. One half doubles in width and the tip curls while ten numbered landmarks ride along. Undo brings the first leaf back exactly.
2. In **Layers**, click a side vein on the leaf or choose it in the list, and change its angle alone.
3. Add **Strokes**, choose Raised or Recessed, and paint. Right-drag still turns the leaf.
4. Switch **Base surface / True geometry / Geometry + shading detail** to see what is real relief.
5. Turn on **Section** and move the cut. The plot is in millimetres and is cut from the displayed triangles.
6. Press **All patterns off**. The plain leaf is a valid result and can be saved.
7. Open **Examples** for sparse, strongly veined and rippled leaves, a junction in grazing light, two deliberate failures, and the move to a heart-shaped leaf.

**Save and open** handles presets (the whole setup), recipes (layers only), snapshots (the evaluated mesh) and OBJ.

## Geometry or shading?

| Detail | In the mesh, sections and export | Only while drawing |
|---|---|---|
| Outline, midrib curve, cupping, curl, edge waves | yes | |
| Veins, undulations, painted strokes | yes | |
| Fine grain, default | | yes, in "Geometry + shading detail" |
| Fine grain, set to real geometry | yes, and marked where the mesh is too coarse for it | |
| Leaf colour, paler veins in the Natural look | | yes |

## What the states mean

| State in the editor | Status in the data | Meaning |
|---|---|---|
| Checked | `valid` | Built, and every check passed at the sampled points |
| Built, not fully checked | `unverified` | A mesh exists, but something could not be confirmed, for example detail finer than the mesh. The area is marked |
| Cannot be built as asked | `infeasible` | Out of range, folded, or passing through itself. The last good leaf stays on screen |
| Calculation failed | `numerical-failure` | The numbers did not come out finite |

Values out of range are refused, never adjusted silently.

## Use the core without the editor

`src/core/` has no dependencies and touches no DOM.

```js
import { build, defaultFixture, defaultRequest, toSnapshot, loadSnapshot } from './src/core/index.js';

const fixture = defaultFixture();
const request = defaultRequest();
const first = build(request, fixture);          // first.mesh.positions is a Float64Array, x y z in mm

request.form.widthRight = 46;                   // same triangles, new positions
const wider = build(request, fixture, { previous: first, freeze: true });

const text = JSON.stringify(toSnapshot(wider, request, fixture));
const again = loadSnapshot(JSON.parse(text));   // throws, naming the problem, if the file was damaged
```

- `request` is the shape, layers and sampling. `fixture` is the leaf outline, stem and landmarks.
- With `freeze`, connectivity and IDs do not change. Without it, `result.rebinds` lists added, removed and kept vertices and veins.
- Right-handed, millimetres, +X from base to tip, +Y the leaf's left, +Z the upper face. Positions are Float64, triangles Uint32.
- Schemas, formulas, ranges and diagnostic codes: [docs/CONTRACT.md](docs/CONTRACT.md).

## Check it

| Command | What it does | Time here |
|---|---|---|
| `npm test` | Unit tests of the core | 0.5 min |
| `npm run verify` | Independent measurements on exported triangles. One case: `node verify/verify.mjs --only <id>` | 6 min |
| `npm run transfer` | The heart-shaped leaf, loaded from JSON through the public API | 10 s |
| `npm run bench` | Build and edit times | 1 min |
| `npm run check:browser` | The real app in Chrome, served and as a single file | 3 min |
| `node verify/selftest.mjs` | The measuring tools against shapes with known answers | seconds |

The measuring code in `verify/lib/` does not import the core. Results, including what failed on the way, are in [RESULTS.md](RESULTS.md).

## Files

- `src/core/` geometry, `src/editor/` the app, `verify/` independent checks, `test/` unit tests.
- `examples/` fixtures, presets, a recipe, landmark matches, a snapshot and three deliberately failing requests. `node scripts/make-examples.mjs` regenerates all of them.
- `verify/shots/` the review sequence, numbered in order.

This is a surface design tool. It does not simulate growth and makes no claim about manufacturing or safety. Three.js is under the MIT licence, included in `vendor/three/LICENSE`.
