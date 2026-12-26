# Gasket Closure Bench

An inspection tool for a split gasket mesh in a flat or 20 degree curved cover. It tells a true closed contact strip from a hairline gap that looks the same, and locates a leak route, for example near one end of the seam.

It has three parts: an independent inspector that needs only triangles and declarations, a parametric generator for test poses, and a 3D studio in the browser.

These are geometric software tests on meshes. The tool makes no statement about pressure, fluid tightness, safety, manufacturing or hardware.

## Start the studio

Needs [Node.js](https://nodejs.org) 22 or newer and a current desktop browser with WebGL 2. Nothing has to be installed or downloaded: Three.js 0.188.0 is included in `vendor/`, and the server listens on 127.0.0.1 only.

```
cd gasket-closure-bench
node scripts/serve.mjs
```

Open the address it prints, normally http://127.0.0.1:5178/. `npm start` does the same, and `--port 6000` picks another port.

`node scripts/make-web.mjs <new folder>` collects the studio as plain files for any static web host.

Press **Tour** at the top right for a review sequence of six steps: a closed strip, a gap of 2e-6 that looks identical, a leak at one end, a false bridge, a crossing, and a mesh from another generator.

### Finding your way

| Area | What it does |
|---|---|
| Generator, Fault library, Mesh file (left) | Choose the source. Mesh file also accepts a drop anywhere in the window and does not use the generator. |
| Verdict (right) | Contact closed, open, fault, unresolved or invalid input, with reasons and measurements |
| Seam map (bottom) | The seam unrolled: along it left to right, inside to outside top to bottom. It marks the first failing station, the largest break and the leak route. |
| Section at cursor, Magnifier | A cut through the real triangles at the cursor with the measured opening, and a strong zoom into the map |
| Interval check (tab beside Seam map) | Checks a whole motion, not only its start and end |
| Exact, Measured (top) | Exact takes coordinates as they are. Measured treats anything below the uncertainty of 1e-5 D as unresolved, so it never reports closed. |

A request that cannot be built is refused, never adjusted. The last valid mesh stays on screen and a banner gives the reason.

## Check it from the command line

| Command | Purpose | Time on 4 cores at 2.1 GHz |
|---|---|---|
| `npm test` | 193 unit and regression tests | 40 s |
| `npm run verify` | Fault library, variants, independent section measurements, sweeps, continuous motions. Writes `results/verify.json`. | 2 min |
| `npm run transfer` | Outside meshes through the public API. Writes `transfer/transfer-report.json`. | 2 s |
| `npm run bench` | Timings, writes `results/bench.json` | 1.5 min |
| `npm install`, then `npm run test:browser` | Drives the studio in an installed Chrome. Writes `results/browser.json` and screenshots. | 1.5 min |

Only the browser check needs `npm install` (playwright-core 1.63.0, pinned). Set `CHROME_PATH` if Chrome is not found. One case can be repeated with, for example, `node scripts/verify.mjs --only sweeps --case curved/taper/60`.

## Use the inspector in your own code

```js
import { readFileSync } from 'node:fs';
import { loadSnapshot, defaultPolicy, inspect, inspectInterval } from './src/index.js';

const snapshot = loadSnapshot(readFileSync('examples/transfer/corner-defect.json', 'utf8'));
const report = inspect(snapshot, defaultPolicy(snapshot));

report.verdict;                 // 'open'
report.coverage.interruptions;  // where contact is missing along the seam
report.path.bandS;              // where the leak route crosses the contact band
report.events;                  // classified triangle pairs, with triangle indices
```

`inspectInterval(before, after, policy, { type: 'linear' })` checks the motion between two poses of one mesh. The motion must be declared as `linear` or as `{ type: 'bounded', deviation }`. Without that the interval is `unresolved`.

To bring your own mesh, write a snapshot with positions, indices, one material ID per triangle, the material pairs that may touch, and a `seal` block that names the two sealing surfaces, inside, outside and stations along the seam. `examples/transfer/corner-closed.json` is a complete example and [docs/CONTRACT.md](docs/CONTRACT.md) defines every field.

The mesh must be indexed: neighbouring triangles have to share vertices. STL-style triangle lists have to be joined within each body first, but A and B must never be joined to each other.

## Use the generator

```js
import { build } from './src/index.js';
const result = build({ approach: 0.7, taper: 0.01, segmentsB: 60 }, { kind: 'curved20', scale: 1 });
result.status;     // 'ok', 'infeasible' or 'numerical-failure'
result.requested;  // echo of the request with units
result.achieved;   // measured from the finished vertices, with units
```

Units are design units (du) and degrees. `src/build/session.js` adds undo, redo, reset, presets and explicit rebinds when the mesh connectivity changes.

## How contact is decided

- Every sign that decides contact is exact: Float64 first, with BigInt where rounding could matter. Contact means coincident geometry with opposing normals on an allowed pair. A certified positive gap is never contact, however small.
- Side A and side B keep separate vertices and material IDs. Shared vertices across the seam are reported as a weld, which is a fault.
- The leak search runs on the sealing surface. Each cell is certified blocked, certified open, or undecided and refined. Channels that stay undecided make the result unresolved.
- For motions, a segment is called clear or allowed contact only if a certificate holds for the whole segment. Frames are never used as proof for the time between them.

## Folders

| Folder | Content |
|---|---|
| `src/inspect` | Inspector and motion check, no import from the generator |
| `src/build`, `src/fixtures`, `src/core` | Generator, fault library with expected outcomes, snapshot format |
| `app`, `vendor` | Studio and the included Three.js |
| `transfer` | A second, unrelated mesh generator and its runner |
| `examples` | Presets, fixture meshes, negative meshes, transfer meshes |
| `scripts`, `test`, `results` | Commands, tests, recorded results |

`node scripts/make-presets.mjs`, `node scripts/make-examples.mjs` and `node transfer/generate-transfer.mjs` rebuild all example files locally.

Measured results, failures found on the way and known limits are in [RESULTS.md](RESULTS.md).
