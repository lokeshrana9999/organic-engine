# Results

Measured on 24 December 2026 in a shared cloud container: Intel Xeon 2.30 GHz, 4 logical cores, 15.7 GiB, no GPU, Node 22.24.0, Chrome 159 with software WebGL. Core SHA-256 `1d7dd43b12aa...4c63` ([docs/FREEZE.json](docs/FREEZE.json)).

| Run | Outcome |
|---|---|
| `node verify/verify.mjs` | 525 of 525 checks pass, 111 s |
| `node verify/transfer.mjs`, first run after the freeze | 36 of 36 pass |
| `node scripts/browser-check.mjs` | 96 of 96 pass, no console errors, no external requests |

Four identical software-WebGL "GPU stall due to ReadPixels" notices, caused by taking screenshots, are excluded from the console count by exact text.

## Brief cases

Values below come from exported triangles, read by code that shares nothing with the builder.

| Case | Requested | Observed | Verdict |
|---|---|---|---|
| Straight coupon, withheld s = .17 .29 .47 .73 .93 | perimeter 4, area 1.2732 | 3.9984 (0.04% low), 1.2712 (0.16% low); arc 10.000, chord 10.000 | pass, limit 1% |
| Beam bypass, 10 lengths from 10.2 to 13 | perimeter 4, clearance at least 0.1, flanges fixed | worst perimeter error 0.04%; clearance 0.305 at 10.2, 0.969 at 10.6, 2.579 at 13; flange vertices moved at most 4e-15 du (rounding) | pass |
| Flat section, aspect 1 to 2.4 at .60 | perimeter held | area 1.271 to 0.989, perimeter 3.997, aspect 2.397, largest frame step 3.6 degrees | pass |
| Length 8 with flanges 10 apart | refusal | `infeasible / LENGTH_BELOW_CHORD`, stage `pre-solve` | pass |
| Remote self-crossing | refusal despite gentle curvature | `infeasible / REMOTE_SECTION_COLLISION`; smallest bend radius 2.96 du; 534 crossing triangle pairs found independently | pass |
| Transfer | adapters, or a diagnosed refusal | see below | pass |

Smooth and tessellated values are separate in every result. On the coupon the smooth perimeter is 4.0000 and the 64-sided mesh measures 3.9984.

**Three options at length 10.6 and perimeter 4**

| Option | Clearance | Smallest area | Smallest opposing clearance | Result |
|---|---|---|---|---|
| Under, round | 0.969 du | 1.273 du² | 1.273 du | meets every goal |
| Under, flattened | 1.222 du | 0.991 du² | 0.674 du | meets every goal |
| Over, round | -0.023 du | 1.273 du² | 1.273 du | hits the beam; the length lock is the cause, and 10.697 du would clear |

## What the independent check found

The first full verifier run failed 16 of 525 checks ([docs/verify-report-before-fixes.json](docs/verify-report-before-fixes.json)). All were real faults in the core. The cases stay in the suite.

| Fault before | After |
|---|---|
| A 0.5 du block inside the duct was called clear by 0.283 du, because its corners lay exactly on section planes. A bar through both open ends was missed too | Reported as contained, goal fails |
| Ducts crossing between two stations came back `ok` (15 of 68 wide loops, 27 of 40 slim ones missed) | 0 missed; distant wall bands are now tested triangle by triangle |
| Holding area with an inside-out section gave NaN vertices | Refused as `SECTION_AREA_LOST` |
| 25 of 261 accepted covers crossed themselves | Refused as `COVER_SELF_CROSSING` |
| Undo availability, "stale" and the current request never updated in a session | Live |
| The snapshot loader accepted four kinds of corrupt data | All 20 corrupt files refused |
| The evaluator silently clamped s above 1 | `RangeError` |
| Some misspelt fields were ignored | Refused |

**Most important editor defect, before and after.** The inspector and step bar stayed at their starting values while the duct changed, caused by the session fault above. Before: [before-controls-frozen.png](docs/screens/before-controls-frozen.png). After: [6-self-crossing.png](docs/screens/6-self-crossing.png). A second one: the refusal banner covered the inlet ([before](docs/screens/before-banner-over-duct.png), [after](docs/screens/5-refused-length.png)). A later pass found that a preset with omitted optional fields crashed the inspector. It now loads, and every supplied preset is in the browser check.

## Sampling and sweeps

- **Double sampling.** From 80 x 64 to 160 x 128 and on to 320 x 256, perimeter, area and length converge at order 1.98 to 2.10. Clearance converges irregularly (order 0.98 to 3.2) because its nearest point moves between facets. Cuts between mesh rings are single closed loops and converge at the same rate.
- **Scalar sweeps.** 30 sweeps of 101 values, forward and back, 6,060 builds. Forward and back agree bit for bit and connectivity never changes. One jump: with length locked at 10.6, moving both handles from z = 0 to 0.016 flips the bulge to the other side (3.16 du). This is documented behaviour, not fixed.
- **Paired extremes.** 1,300 requests: 958 ok, 341 infeasible, 1 unverified.
- **Seeded mixed requests.** 480 requests, seed 20260611: 135 ok, 305 infeasible, 37 unsupported (outlet mark needs an adapter), 2 numerical failures, 1 unverified.
- **Agreement.** No accepted mesh that was tested crosses itself. All 328 rejections by sampled checks were confirmed, 19 of them only on the smooth wall because the fold is narrower than a mesh cell. Clearance differs from the independent value by at most 5.9e-4 du.

**Skipped or unresolved**

- 234 paired and 121 mixed requests were refused before meshing, so there was no geometry to judge.
- Self-intersection was run on 432 of the paired and 292 of the mixed meshes. It was skipped on 634 and 67.
- Two requests stay `unverified` by the core while their triangles look clean: `pair 822` and `mixed 468`. Replay with `node verify/verify.mjs --replay "mixed 468"`.
- In the mixed set the coarse mesh perimeter falls up to 2.3% below the smooth one on extreme shapes. The 1% limit applies to the smooth perimeter; use finer sampling there.
- The radial comparison is shown in the editor and was not independently re-derived.

**Guarantee or observation.** For the meshes listed: manifold structure, orientation, boundary loops, parentage, triangle crossings and triangle-to-beam distance cover every element. Everything about the smooth wall between samples, and every parameter value between sweep steps, is a sampled observation.

## Transfer

Fixture: [examples/transfer.json](examples/transfer.json), written by the verifier's author and never passed to the core before the freeze. Asymmetric inlet with 47 uneven samples (perimeter 4.49), elliptical 64-sample outlet rolled 37 degrees and tilted, S-bend, one joist.

First run: 36 of 36 pass, so there is **no first failure to record** ([output](docs/transfer-first-run.txt), [report](verify/transfer-report.json)). Every inlet sample lies within 0.0013 du of the exported ring, clearance is 0.375 du by both methods, and frames do not flip.

| Request | Answer |
|---|---|
| All adapters removed | `unsupported / LOOP_NEEDS_RESAMPLING` |
| Without `inlet.resample` | `unsupported / LOOP_NEEDS_RESAMPLING`, 47 samples against 64 |
| Without `inlet.station` | `infeasible / FLANGE_SHAPE_CONFLICT`, 0.207 du apart |
| Without `outlet.station` | `infeasible / FLANGE_SHAPE_CONFLICT`, 0.093 du apart |
| Without `outlet.phase` | `unsupported / OUTLET_PHASE_MISMATCH`, 16.3 degrees |

## Timings

Cold build in a fresh process, 80 x 64: 83 ms median, 90 ms worst of 7. Warm edits, 300 each, in ms:

| Mesh | Vertices / triangles | Generation p50 / p95 / worst | Validation p50 / p95 / worst | Total p50 / p95 / worst |
|---|---|---|---|---|
| 80 x 64 open | 5,184 / 10,240 | 0.7 / 1.4 / 4.8 | 10.0 / 12.7 / 15.4 | 12.4 / 15.4 / 18.3 |
| 80 x 64 with cover | 6,497 / 12,800 | 1.4 / 2.0 / 3.3 | 30.6 / 40.6 / 49.4 | 33.7 / 43.8 / 52.7 |
| 160 x 128 open | 20,608 / 40,960 | 1.7 / 2.7 / 3.9 | 59.5 / 72.8 / 81.1 | 63.0 / 77.0 / 85.3 |

Generation excludes the route solve (about 1 ms, listed in [docs/bench.json](docs/bench.json)).

In the browser, 60 edits at 80 x 64, **software-rendered**: drawing 1.2 / 1.6 / 2.5 ms (CPU submission only), edit to next presented frame 47 / 55 / 87 ms. GPU drawing and presentation times are **unavailable**: this machine has no GPU.
