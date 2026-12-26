# Results

Core 1.0.0, run on 25 December 2026 on an Intel Xeon at 2.10 GHz (4 logical CPUs, 15.7 GB), Linux, Node 22.24.0. Full output: [results/verify.txt](results/verify.txt), [report.json](results/report.json), [transfer.json](results/transfer.json), [browser.json](results/browser.json), [bench.txt](results/bench.txt).

All figures are software test results on generated fixtures. They say nothing about strength, pressure, safety or manufacture.

## Outcome

| run | result |
|---|---|
| `npm run verify` | passed, 0 failures. 8,396 attempts: 6,314 accepted, 2,073 infeasible, 9 rejected, 0 unresolved, 0 skipped. 3,176 meshes re-measured |
| `npm run verify:transfer` | passed, 0 failures. 2,792 attempts, 1,086 meshes re-measured |
| `npm test` | 63 of 63 |
| `npm run test:browser` | 35 of 35 in headless Chrome, no console errors, no non-local requests |

`verify/measure.js` reads exported JSON triangles and imports nothing from the core. It was written by a separate session that never saw the core's source. Mistakes in its route walker were later corrected by the core's author (listed below), so it is independent code but not an untouched referee.

## Trials

| | round 48/48 | oblique 47/64, shifted seam | transfer 48/60, tilted oval, offset outlet |
|---|---|---|---|
| mesh at sampling 1 | 3,600 vertices, 7,056 triangles | 4,530 / 8,902 | 4,194 / 8,232 |
| mesh at sampling 2 | 14,256 / 28,224 | 17,962 / 35,608 | 16,620 / 32,928 |
| boundary loops, components, Euler number | 2, 1, 0 | 2, 1, 0 | 2, 1, 0 |
| largest dimension drift in any sweep (target 1 %) | 0.40 % | 0.12 % | 0.34 % |
| largest drift in combinations | 0.41 % | 0.47 % | 0.37 % |
| pinned IDs, held ring drift | exactly 0 | exactly 0 | exactly 0 |
| default clearance / required | 15.97 / 10 mm | 15.48 / 9 mm | 13.98 / 9 mm |
| forward and back difference over 101-value sweeps | 0 | 0 | 0 |

- **Smooth join.** The largest angle between triangles at either joint on the refined surface stayed under the 5° target in all fifteen refined close looks. At the default shape it was 3.7° or less.
- **Correspondence.** On the oblique fixture the monotone match distorts less than arc length (0.009 against 0.046) and is selected. It is strictly increasing in both directions of travel, and reversing the input reverses the map to 1e-16 of a turn. On the round fixture both maps are the same and arc length is kept.
- **Unequal counts.** 47 → 53 → 58 → 64 and 48 → 54 → 60. Every redirected vertex is listed, has 5 to 7 edges, and lies outside the fillet.
- **Baseline against double sampling.** Over 100 cuts per shape, on and between stations, area differs by at most 0.3 % and centroid by under 0.01 mm.
- **Solid wall, reported separately.** Closed with one component; at 1.5 mm asked, measured thickness is 1.48 to 1.51 mm on all three fixtures.

### Exact and sampled

- **Exact for every shape a session can reach:** two faces per interior edge, one fan per vertex, orientation, components and boundary loops. They depend only on the triangle list, which is compared after every edit and does not change. Pinned IDs are compared at zero tolerance on every accepted request.
- **Sampled only:** dimensions, join angles, quality, clearance, the open route, self-intersection. Nothing is claimed between samples. Self-intersection, hanging nodes and wall continuity were measured at every 10th sweep step, every 5th combination and all close looks.

### Refused requests

The sweep ranges reach into impossible values on purpose, and 1,035 distinct requests were refused (each also replayed in reverse). They are counted by reason with a first witness in `results/verify.txt`. Two things to know:

- **Random mixed requests are mostly refused:** 34 of 200 were accepted on round, 44 on oblique, 41 on transfer. Values that work alone often conflict, mainly a short adapter with a large radius, or a big move with a short blend.
- **Paired extremes:** 129, 133 and 130 of 180 were accepted.

## Damaged inputs

All 13 cases in `fixtures/negative` get the documented answer, and every offered repair gives a valid part. Repairs run only on request.

**Why a watertight-looking exterior is not enough.** In `hidden-pillow`, a thin closed pillow floats inside the tube. Measured on its own, that tube has the right two boundary loops, two faces on every edge, consistent orientation and one fan per vertex, so every edge test passes. The passage is still blocked. Only the component count and the route probe show it. `hidden-lid`, a membrane sewn to the wall, also looks right outside but has edges with three sheets.

## Defects found and fixed

The first full run found real defects in the core. Each one is kept as a regression test in `tests/core.test.js`.

**Most important, seen in the render: a kinked tube was accepted.** Oblique fixture, sampling 1. A steep response with a short blend turned the tube wall 77.8° from its rest direction, and the core reported "OK". It now refuses with `TUBE_FOLDS` (limit 40°, witnesses 100639, 100703, 100640).

| before | after |
|---|---|
| ![before](docs/evidence/kink-before.png) | ![after](docs/evidence/kink-after.png) |

```
node verify/repro.js '{"panel":"fixtures/oblique.panel.json","tube":"fixtures/oblique.tube.json","base":{},"edit":{"width":29.55727415060112,"length":31.977014354869723,"sideBias":4.657935695722699,"tiltDeg":-2.8820673025911674,"adapterRadius":9.384121655822964,"blendLength":31.440434398078356,"heldStation":56.609995817551386,"response":2.376384111586958,"flex":{"amplitude":-1.8097080122679472,"rockDeg":-2.1290285820141435}}}'
```

| defect | first failure | expected | observed | fix |
|---|---|---|---|---|
| Fillet radius off on short or offset adapters | transfer, `length` 12.96 | 3.5 mm ± 1 % | 3.546 mm | fillet arcs now lie square to the hole edge |
| Clearance overstated where the route runs sideways | round, `sideBias` −12 | 13.27 mm | 14.29 mm | read from a cut square to the route |
| Two lids sharing the hole edge counted as one | `two-lids` | `MULTIPLE_LIDS` | accepted | discs counted by Euler number |
| Signed area of a tilted mount not projected | oblique, default | 737.1 mm² | 753.6 mm² | projected on the hole axis |
| Open passage reported as blocked | oblique and transfer, default | open | `PASSAGE_BLOCKED` | cuts follow the ring planes |
| Dimple flank counted as an unintended bend | round, default (edge 772–773) | about 8° | 17.4° | whole dimple tagged in the fixture |

**Mistakes in the verifier, corrected after tracing each case.** Its route walker took the domed panel's own cut for the tube wall, and turned its cutting plane so fast that consecutive cuts crossed. Both made it call open passages blocked. After the second fix its clearance was also re-read square to the route. No tolerance was loosened.

## Transfer fixture

`verify/transfer.js` loads two files from disk and uses only the public API, with no viewer and no shape-specific code. The transfer fixture was part of the verification from the first full run, and it exposed the fillet defect above. The construction method therefore changed after transfer was first seen. The numbers here come from a rerun after the core's code was final.

## Timing

Milliseconds, p50 / p95 / worst over 300 warm edits. Cold build is the median of 9 builds from fresh objects, with the first build in the process alongside.

| fixture | cold build (first) | generation | validation, full | validation, quick (while dragging) |
|---|---|---|---|---|
| round | 128 (280) | 2.3 / 3.0 / 16.7 | 16.4 / 20.7 / 42.6 | 9.1 / 10.9 / 21.1 |
| oblique | 137 (166) | 1.3 / 2.2 / 3.1 | 22.3 / 30.6 / 41.7 | 12.4 / 13.6 / 34.2 |
| transfer | 116 (117) | 1.0 / 1.9 / 3.9 | 20.6 / 22.1 / 45.2 | 11.3 / 12.9 / 32.5 |

Editor in headless Chrome, round fixture, 300 edits: drawing 24.6 / 28.6 / 51.4; edit to finished frame 66.7 / 83.5 / 113.6. This machine has no GPU, so drawing used software rendering (SwiftShader). Timings on a real graphics card are unavailable.

## Not covered

- Browsers other than Chrome, and real GPUs.
- Triangles that overlap exactly in one plane are not caught by the self-intersection test.
- Sampling 2 was checked at five requests per fixture, not swept.
