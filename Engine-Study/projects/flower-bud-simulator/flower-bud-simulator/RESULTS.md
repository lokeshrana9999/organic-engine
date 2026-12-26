# Results

All numbers are *sampled observations* at the poses tested unless marked as a guarantee. Units are mm. Hardware: cloud container, Intel Xeon 2.60 GHz, 4 logical cores, 16 GiB, Node 22.24.0, no graphics card. Dimensions and thresholds are software test targets only.

## Summary

| Question | Answer |
|---|---|
| Does the default flower (5, 7 and 9 petals) close and reopen without crossings? | Yes, at 101 openings each way |
| Does it return to the same bud? | Yes, bit for bit. A pose depends only on the request and the opening (guarantee) |
| Spine length drift | At most 0.0013% in all sweeps (target: below 3%) |
| Sweeps | 3,668 poses: 3,648 ok, 13 infeasible, 7 numerical failures, 0 unverified, 0 skipped |
| Poses called ok that contain a crossing | 0 of 775 rechecked |
| Tests | 21 core, 19 verifier, 86 browser and 5 embedding checks pass |

## The defect that mattered most: a gaping bud tip

The first complete version passed its tests, but from overhead the closed bud showed a spiral opening with coarse, polygonal margins. That is the hero shot. The petals now taper and wind more tightly and the mesh is finer near the tip.

| Closed default bud | Before | After |
|---|---|---|
| Hole in the outer ring seen from above, widest | 3.05 | 0.78 |
| Same hole, equivalent diameter | 2.63 | 0.39 |
| Sharpest fold | 83° | 46° |
| Thinnest spot (0.5 requested) | 0.357 | 0.466 |
| Triangles | 30,864 | 43,296 |
| Warm generate + fit, median | 39 ms | 59 ms |
| Smallest gap (0.06 requested) | 0.061 | 0.052 |

The last two rows got worse. Images: `results/before-after/`. Reproduce the "after" column with `node scripts/tip-metrics.mjs examples/default-closed.snapshot.json`.

## A defect found in use: the editor did not open in a file preview

The single file started its solver in a worker made from a blob. A preview pane that replaces blob addresses refused it, and the page stayed at "Loading the editor…". The editor now tries a blob worker, then a data worker, then solves on the page itself. `npm run test:embed` opens it in five kinds of frame, including blocked blobs, blocked workers and a sandbox; all five give the same mesh, bit for bit. Without a worker, playback is less smooth and the motion check runs only on request, because it pauses the page.

## Review cases (`npm run review`)

1. **Two petals.** Separate, edge-touching (0.002 apart; anything under 0.02 counts as touching), overlapping in projection (0.065 apart) and crossing (566 triangle pairs, made by switching the fit off). The independent verifier gives the same four verdicts from the exported triangles.
2. **Compact bud.** Coverage: a target of radius 1.5 on the axis is hidden from above and from six oblique directions. It stays hidden up to 2% open; 6% of it shows from above at 5% open and 52% at 10%. Contact, separately: no crossings in 252 pairs, all 21 petals present, no tip escapes.
3. **Inner petal R2P3, 20% longer with a 40° tip curl.** Closes and reopens at 101 samples. Bases and ids unchanged, spine drift 0.0004%, area change -0.07% to +0.32% (all petals: -0.59% to +1.47%), thinnest spot 0.460. Inside the closed bud the curl gives way; requested and achieved curl are reported apart.
4. **Too little space.**
   - Enlarging the middle ring works up to scale 1.3976. The earliest conflict is at 1.3977: the tip of R1P2 is trapped at 85% of its length by R0P0 and R1P3, which needs 5.11 of displacement against a budget of 5.
   - A tip trapped between two moving neighbours (R1P2, 25% longer, 45° outward curl held) stops closing at 10.2%, blocked by R0P2 and R1P3.
   - With a schedule that opens the inner rings first, both endpoints are clear, but closing stops at 79.1%: R1P2 meets R0P2.
5. **Transfer to an oval base.** See the next section.

## Transfer (`npm run transfer`)

`scripts/transfer-check.mjs` uses only the public API and the independent verifier. It copies the default flower's opening schedule onto three two-ring flowers with an oval base.

| Fixture | Role | ok poses | Smallest gap / requested | Target seen from above when closed |
|---|---|---|---|---|
| `transfer-oval` | Tuned while the core was built | 101 of 101 | 0.047 / 0.08 | 0% |
| `transfer-oval-first` | The earlier version of it, kept as a harder case | 101 of 101 | 0.004 / 0.08 | 14.2% |
| `transfer-oval-unseen` | Written after the method was frozen, run once, not tuned | 101 of 101 | 0.033 / 0.06 | 1.2% |

Smallest gaps come from five exported openings. First failure: none. Forward and reverse agree bit for bit at all 101 openings, so there is no path dependence in the pose, and the saved pose returns exactly. The gaps fall short of the requested clearance near the tips, and two of the three do not fully hide their centre. The first fixture was retuned when the tip was fixed, so only the unseen one is a true transfer test.

## Sweeps (`npm run sweeps`)

101 values forward and back for the opening and 11 other scalars, then paired extremes, seeded mixed requests and doubled sampling. No forward/back mismatches.

- **First failure:** `clearance = 0`. R2P0 and R2P1 cross beside their fixed strips. Expected no crossing, observed 36 triangle pairs. `node scripts/sweeps.mjs --case "clearance@0#0"`
- **Other infeasible cases:** paired extremes, mostly 35° cup or 30% extra length combined with a second extreme. They exceed the 5 mm displacement budget.
- **Seven numerical failures, unresolved:** a petal crosses itself near the tip and four repair rounds do not clear it. Cases: `pair.thickness=0.2.edgeRoll=45`, `pair.thickness=1.edgeRoll=45`, `mixed.11` (two openings), `mixed.25`, `mixed.117`, `mixed.118`. This does not prove those shapes cannot fit. They stay in the suite.
- **Baseline against doubled sampling:** all 20 verdicts agree. Length changes by at most 0.0007% and area by 0.40%, but matching vertices move by up to 1.06 (0.57 in the closed default).
- **Offset cuts:** 24 planes through the closed default, half of them shifted by half a cell, show no overlapping sections and no open loops. The thinnest section reads 0.410.

Every failure with its parameters, witnesses, expected and observed values and command is in `results/sweeps.json`.

## Timings

Default flower: 21 petals, 21,692 vertices, 43,296 triangles. Cold build: median 509 ms, worst 534 ms (5 fresh processes).

| ms | p50 | p95 | worst | Edits |
|---|---|---|---|---|
| Generation | 9 | 16 | 18 | 300 |
| Generation + fit | 59 | 108 | 130 | 300 |
| Validation | 81 | 138 | 151 | 300 |
| Drawing, submit | 1.5 | 1.9 | 2.1 | 40, browser |
| Drawing, until finished | 146 | 157 | 157 | 12, browser |
| Input to presented frame | 269 | 282 | 286 | 40, browser |

Drawing used software rendering, so it says little about a normal computer. "Presented" is the animation-frame callback after the draw. **Unavailable:** true display presentation and graphics-card speed.

## Known limits

- Clearance is a target for the fit; only crossing is a hard limit. Poses marked ok can be closer than the clearance.
- Folds near the tips can be thinner than authored. The worst ok pose sampled had 47% of its requested thickness at one spot.
- Freedom from crossings between tested openings is sampled, not guaranteed. The motion check bisects the first failure it finds.
- "Infeasible" is relative to this family of shapes and to the 5 mm budget. It does not prove that no arrangement exists.
- The bud tip opens quickly: the hole is about 2 mm wide at 5% and 7 mm at 10%.
- First-time playback solved about 4 poses per second here, measured before the mesh became finer. Repeat passes reuse solved poses.
- Only Chrome was tested, and only in the cloud container.
