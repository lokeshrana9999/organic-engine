# Tide Cradle V2 — The Returning Tide

One living seed sculpture in a local 3D editor. A single pale-edged leaf uncoils from the closed crown, crosses the left shoulder, winds behind the supporting root, ends in a free tip under the bridge, and returns the same way before the crown closes over it. The roots, the bridge, the flower and the well are one connected surface, so a stance bends all of them.

## Run it

You need Node 20 or newer. There is nothing to install and nothing leaves the machine.

```
node serve.mjs
```

Open **http://127.0.0.1:4318/**. The server stays up until you press Ctrl+C. To use another port, add it to the end of the command. `start-tide-cradle.cmd` in the workspace root does the same.

## Controls

| Where | What it does |
|---|---|
| Bar at the bottom | Deployment from 0 (sheltered) to 1 (wrapped). Drag it, type a value, pick a named stage, or press Play. Space also plays |
| Blue handles on the pads | Drag to spread and swing a root. Hold Shift to lift it |
| **Pose** | Stances, spread, swing, flexion, lift, pins, load share, locked deployment, mirror |
| **Leaves** | Side bias, hood, fullness, attachment depth, packing gap, and size, thickness, edge, roll, curl, wrap and order of each leaf. "Record as new rest size" makes a growth edit permanent. Double-click a leaf to select it |
| **Well** | Length, entry, twist, two bends, five sections with four walls each. Teal and amber handles appear in the view |
| **Surface** | Seven zones with their own pattern, strength, direction and seed. Hand brush: raise, recess, smooth, protect |
| **Inspect** | Matte, wire, ribbon tracking, isolation, four kinds of cut, ruler, contacts and balance, local movement, certified motion |
| **Saved** | Named comparisons, nine-pose grid, save and open files, mesh density, planted failure examples |

Drag the background to orbit and scroll to zoom. Ctrl+Z undoes. The named views reframe the plant as it changes, until you move the camera yourself.

## What the badge means

| Badge | Meaning |
|---|---|
| Preview | Solved, not checked yet |
| Valid | A second thread solved the same settings again and found no fault in that mesh. For a closed pose it also certified the seam |
| Not possible | The request was refused. The last valid shape stays on screen, and the panel says what conflicts and by how much |
| Not verified, Solver failed, Invalid input | No claim is made |

A verdict belongs to one exact set of settings. Changing anything removes it.

## Check it yourself

Run these from `app/`.

| Command | Covers | Time here |
|---|---|---|
| `node --test test/` | Structure, one test per source project, examples | about 1 minute |
| `node verify/run.mjs` | The acceptance sheet: 252-pose matrix, seal, movement, relief, refinement, planted faults, slider ranges, certified motion, speed | about 20 minutes |
| `node verify/run.mjs seal faults` | Only the named sections | seconds to minutes |
| `node e2e/run.mjs` | The real page in a real browser | about 5 minutes |
| `node e2e/capture.mjs` | Screenshots in `../screenshots/final/` | about 10 minutes |

Results are in [RESULTS.md](RESULTS.md), and the raw numbers are in `results/`. The origin of each part is in [REUSE.md](REUSE.md).

## How it is built

| Folder | Contents |
|---|---|
| `src/core` | Recipe in, solved mesh out. No renderer. Order: body, pose, well and join, shelters, stored ranks and ribbon route, relief |
| `src/check` | Judges exported triangles. It has its own distance code and never reads solver clearances |
| `src/work` | Solver thread and checker thread |
| `src/ui` | View and panel. Every view, cut and isolation draws the same solved vertices |
| `vendor` | Unmodified copies of the reused source files, and Three.js |
| `examples` | Recipes with their expected outcome, planted failures, and mesh snapshots |
| `verify`, `test`, `e2e`, `tools` | Checks and authoring tools |

Units are millimetres, right-handed, +Z up, with the front camera on the negative Y side. "Left" is the model's negative X side.

## Limits worth knowing

- The pose model is a declared geometric proxy. It has no forces, inertia or material calibration. Load share is an artist's input.
- With one foot lifted, an even-density body would tip over. The readout says how far the balance point is outside the feet, and the pose stands on a virtual support.
- Not every slider value has a solution. Some combinations are refused with a reason. RESULTS.md lists where each control stops.
- Fine raised lines on the skin and ribbon are sampled by two or three mesh edges, not the five asked for. The renderer shades them from the exact height function, so they look sharper than the mesh is.
