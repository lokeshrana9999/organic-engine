# Soft Material Compression Studio

A 3D bench for comparing how two soft samples change shape under the same press. It shows where material moves when a pad is squeezed, how a side stop redirects the bulge, and whether the sample recovers when the press lifts.

It is an interactive geometric approximation. It uses no measured material data and says nothing about force, safety or manufacturing. Dimensions and thresholds are software test targets.

## Open it

**Quickest:** double-click `dist/soft-material-compression-studio.html`. Everything is inside that one file. No install, server or network is needed.

**From source** (Node 20 or newer, no install needed, Three.js is in `vendor/`):

```sh
node serve.mjs          # then open http://127.0.0.1:5173/
```

A browser with WebGL 2 is required. Only Chromium has been tested.

## Five-minute review

Pick these from the preset menu at the top.

| Preset | What to look at |
|---|---|
| Plate, open and left stop | Opens first. Sample B has a stop 2 mm from its left side. Compare the four bulge plots. |
| 1. Uniform 25% height cut | Calibration block. Height 22.5 mm, both horizontal factors 1.155. |
| Off-centre pad, spread X or Y | Switch to **Displacement**, then drag **Position X**. The pattern follows the press. |
| Rounded bar, block and pear | Same motion on a shape of uneven thickness. Drag the section plane or its slider. |
| Closed sides, too much volume | Rejected with the space available. The last valid shape stays on screen in grey. |
| 4. One triangle is missing | A damaged mesh is refused, because no volume can be stated. |
| Full and partial recovery | Press lifted: A is back at rest, B keeps 20% of the stroke. |

Then press **Play** to run load and release.

## Using the editor

- **Shared motion** (press shape, compression, tilt, position, contact width, edge softness) always applies to both samples, as equal travel in mm.
- **Sample A / Sample B** hold what may differ: shape, base, side stops, spread, volume, recovery, mesh.
- **Matte, Displacement, Strain, Wire** change the view. Strain is a geometric estimate: change of surface area against rest.
- **Section** moves a plane through the real triangles. **Cutaway** opens the sample there.
- **Measurements** keep requested and achieved values in separate columns.
- **File** exports the measurement table (CSV, 21 poses), a snapshot, or a replayable comparison, and loads them again. **Presets** saves your own.
- **Diagnostics** lists every check with its observed value and limit, and marks the triangles that failed.
- The camera moves only when you move it or press **Fit**.

| Status | Meaning |
|---|---|
| Verified | A shape was found and every geometry check passed. |
| Unverified | A shape was found; the full checks have not finished yet. |
| Infeasible | Proven impossible, with the limit as a number. |
| Numerical failure | No valid shape found, but not proven impossible. |
| Invalid input | A setting or a mesh is outside what the tool accepts. |

"Edge softness" is the edge radius of the press in mm. It is how the brief's "corner softness" was read.

## Use the core without the editor

`core/` is a plain ES module with no DOM and no Three.js.

```js
import { build, createSample, defaultRequest, measurementRow } from './core/index.js';

const fixture = createSample('rounded-block');       // or loadFixture(JSON text) for your own mesh
const request = defaultRequest({ compression: 0.3, press: { type: 'pad', width: 28, x: 15 } });
const result = build(request, fixture);

result.status;                                       // 'ok' | 'infeasible' | 'numerical-failure' | 'invalid-input'
result.mesh.positions;                               // Float64Array, xyz in mm
measurementRow(result);
```

Units are mm, axes are right-handed (X length, Y width, Z up), the support is z = 0. All data shapes, the deformation method and its limits are in [docs/CONTRACT.md](docs/CONTRACT.md).

## Check it yourself

| Command | What it does | Time here |
|---|---|---|
| `npm test` | Core unit tests | seconds |
| `npm run verify` | Independent verification: own measuring code on exported triangles, five review cases, sweeps | 4 min |
| `node scripts/verify.mjs --quick` | Shorter version of the same | 1 min |
| `node scripts/verify.mjs --repro vi-a44692fef3` | Rebuilds one recorded failure | seconds |
| `npm run transfer` | Same motion on the pear through the public API | 1 min |
| `npm run bench` | Mesh size, cold and warm build times | 3 min |

None of these needs an install. The next three do, once and with network access: `npm ci`, then `npx playwright install chromium`.

| Command | What it does |
|---|---|
| `npm run build` | Rebuilds `dist/`. Run it after any change in `core/`, `app/`, `examples/` or `fixtures/`. |
| `npm run check:browser` | Drives the real editor, served and as the single file, and writes `docs/screenshots/`. |
| `npm run bench:browser` | Draw and frame times. |

`node fixtures/generate.mjs` and `node examples/generate.mjs` recreate every fixture and example.

## Folders

| Folder | Content |
|---|---|
| `core/` | Samples, deformation, measurements, checks, import and export |
| `app/`, `index.html` | Editor |
| `scripts/`, `reports/` | Verification, transfer, timing, and their results |
| `fixtures/`, `examples/` | Test meshes, one damaged on purpose, and example requests |
| `test/` | Core unit tests |
| `docs/` | Brief, data contract, screenshots |
| `vendor/` | Three.js 0.188.0 (MIT) for offline use |

Results, failures and limits: [RESULTS.md](RESULTS.md).
