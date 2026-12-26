# Adaptive Clay Workbench

Cut a fine groove, raise a ridge and press shallow stamps into a broad, coarse ceramic relief, without subdividing the
whole object. Detail is refined only where a mark needs it. Appearance, topology and identity are checked on every edit
and every change of display resolution.

Dimensions and thresholds are software test targets in abstract design units (du). Nothing here is a statement about
manufacturing or safety.

![Opening view](results/screens/served-01-open.png)

## Run it

Needs Node 20 or newer (developed on 22.24). The editor needs no install and no network.

```sh
node serve.mjs              # then open the printed http://localhost:4173
```

Or double-click `dist/clay-workbench.html`, one file with everything inside it.

`npm ci` is only needed to rebuild that file or to run the browser test. Versions are pinned in `package-lock.json`:
Three.js 0.188.0 (vendored in `vendor/`), esbuild 0.28.2, playwright-core 1.63.0.

| Command | What it does | Time here |
|---|---|---|
| `npm test` | Unit tests of the core and the measurement module | 20 s |
| `npm run verify` | Independent verification from exported triangles (`verify:quick` for a shorter one) | 95 s |
| `npm run reach` | Sharp measurement of brush reach round the fold | 45 s |
| `npm run budget` | 40k and 120k trials against a uniform reference of 1.07 million triangles | 40 s |
| `npm run sweep` | 101 values forward and back per scalar, paired extremes, seeded mixes | 3.5 min |
| `npm run transfer` | Independently indexed sleeve through the public API | 36 s |
| `npm run bench` | Cold builds, 300 frozen previews and 300 commits | 4.5 min |
| `npm run browser` | 79 checks in Chromium. Set `CHROMIUM=/path/to/chrome` if it is not found, add `-- --only=drawing` for one part | 6 min |
| `npm run build`, `npm run examples` | Rebuild `dist/`, rewrite `examples/` | seconds |

Every trial writes JSON to `results/` and exits non-zero on failure. Findings are in [RESULTS.md](RESULTS.md).

## Five-minute review

Press **Review** in the top bar. Six steps set up each state: the groove in wire and clay at one framing, two display
levels under a wipe, the hidden side of the fold, a rejected display level, a section, and the transfer sleeve.
Then paint a groove across the panel yourself, press `W` to see where triangles went, and undo it.

Drag with a tool to paint; hold Space or use the right button to orbit. `?` lists the shortcuts. You can paint the next
stroke while the last one is still being built. When strokes need more triangles than the budget allows, the budget is
raised and the status line says so; switch off **Raise for new strokes** to have such strokes refused instead.

## Use the core without a browser

`src/core` has no DOM, no renderer and no dependencies.

```js
import { build, createDefaultScene, defaultRequest, exportSnapshot, loadSnapshot } from './src/core/index.js';

const fixture = createDefaultScene();
const request = {
  ...defaultRequest(fixture),
  strokes: [{ id: 'g1', kind: 'groove', radius: 0.08, strength: 0.03, falloff: 0.8, spacing: 0.05,
              points: [{ face: 40, bary: [0.3, 0.3, 0.4] }, { face: 42, bary: [0.3, 0.3, 0.4] }] }],
};
const result = build(request, fixture);           // the entry point; an optional third argument is only a cache
result.status;                                    // 'ok' | 'infeasible' | 'numerical-failure' | 'unverified' | 'invalid-input'
result.meshes.work.positions;                     // Float64Array xyz; indices is a Uint32Array
result.checks;                                    // requested, achieved, unit, pass, and whether it was sampled or exact
const back = loadSnapshot(JSON.parse(JSON.stringify(exportSnapshot(result, fixture))));
```

| API | Purpose |
|---|---|
| `build(request, fixture, ctx?)` | Full result: meshes `eval`, `work`, `A`, `B`, checks, contact, binding, timings |
| `createSession(fixture, request)` | `preview`, `commit`, `undo`, `redo`, `reset`, `setDisplay`, `snapshot`; keeps the last valid result |
| `importFixture(json)` | Validates and reports topology, warnings and witnesses |
| `refineAdaptive`, `subdivideUniform` | Refinement. Takes any surface function and size field; knows nothing about brushes |
| `errorIndicators`, `estimateError` | Normal variation, sagitta, silhouette and feature ratio, kept separate |
| `transferAttributes`, `relateMeshes` | Moves attributes between levels; parent map between any two bindings |
| `distanceField`, `tracePath` | Geodesic distance and straight paths on the rest surface |
| `exportSnapshot`, `loadSnapshot` | Versioned JSON with typed arrays declared and a content hash |

Measurement lives apart in `src/metrics` (sections, outlines, contact, branch order, topology). The verifier in
`scripts/verify` uses neither: it measures exported triangles with its own code.

## How it works

- **One true surface.** The rest shape is the Loop limit surface of the coarse mesh. Every vertex has an exact dyadic
  anchor (coarse face plus integer weights), so a vertex has the same ID and rest position at every level.
- **Marks belong to the surface.** Strokes are stored as barycentric anchors and evaluated by distance measured along
  the rest surface. They cross face borders and chart seams, go round the fold, and never jump a gap.
- **Refinement without cracks.** Newest-vertex bisection splits both sides of an edge together. Features are sampled
  first (8 intervals per wavelength, 6 across a turn), then the rest of the budget goes where measured error is largest.
- **Three meshes.** `eval` is a uniform grid with fixed connectivity, used for contact. `work` is the adaptive mesh.
  Displays A and B are independent; a display that alters contact, branch order, silhouette or feature sampling is
  rolled back with the reason. "Inspect anyway" shows it, marked as rejected.
- **Frozen drags.** While you paint, the mesh stays as it is and the new stroke is shaded per pixel from its centreline.
  Dragging a slider moves existing vertices only. Releasing commits, which makes a new binding with a parent map.
- **Protected borders** never move. Marks fade out within `protectWidth` (0.06 du) of them, and the fade is reported.

## Files and formats

Right-handed axes, +Y up, +Z towards the viewer. `examples/` holds presets (`clay-request/1`), one full snapshot
(`clay-snapshot/1`) and negative cases. `fixtures/` holds the scenes, the sleeve and the negative meshes
(`clay-fixture/1`). All are generated locally by `scripts/make-examples.mjs` and `scripts/fixtures/make-transfer.mjs`.
The brief is in `docs/BRIEF.md`; the full data and method contract is in `docs/CONTRACT.md`.

## Limits

**Rejected input, with witnesses:** non-manifold edges and vertices, inconsistent orientation, polygons other than
triangles and quads, interior vertices of valence below 3, non-finite coordinates, protected loops that are not mesh
paths, and declared seam pairs whose positions differ.

**Accepted with a warning:** coincident vertices that are not declared as a seam stay separate and are reported, never
welded. Corners with three or more faces have no unique normal, so theirs is a convention. Sharp interior creases are
not supported: a protected interior loop is held in place but the surface stays smooth across it.

**Geodesic support:** exact on the support triangles while the straight path stays on the surface. Behind a hole the
distance is approximate. A path that would cut across a concave border is refused; add points to route round it.
Self-contact is tested only between declared pairs of components or regions.

**Creases inside a mark:** where two dabs meet, or a mark fades at a protected loop, the slope changes abruptly and
no resolution satisfies the normal tolerance. Refinement stops at 1/64 of a wavelength and counts what is left in
`stats.unresolvedLeaves`.

**Memory:** the spikes are the `eval` grid (4x per level) and full snapshots (about 1 MB of JSON per 4,000 triangles, so 31 MB for a 120k mesh).
Uniform displays stop at 2 million triangles and `eval` at 4 million, with an explicit refusal.

**A fresh bind is required** to change strokes on release, the density budget, `evalLevel`, `supportLevel`,
`protectWidth` or the requirements. Switching a display only rebuilds that display. IDs do not change: a vertex or face
that exists before and after keeps its ID, and the binding's map says what was refined, coarsened, added or removed.
