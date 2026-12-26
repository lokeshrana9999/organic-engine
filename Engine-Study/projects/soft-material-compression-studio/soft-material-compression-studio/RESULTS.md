# Results

Measured on 25 December 2026 with the shipped code. Machine: Intel Xeon 2.30 GHz, 4 cores, 16 GB, no graphics card, Node 22.24.0, Chromium 159 with software rendering.

**Outcome:** 230 of 230 mandatory targets met in the independent verification, 48 of 48 core unit tests, and 54 of 54 browser checks in both the served and the single-file form. Some hard poses still have no solution. They are refused, listed below, and kept in the suite.

The verification in `scripts/` reads exported triangles and measures them with its own code (`scripts/lib/`). It does not use the core's measuring functions as evidence. Its checkers were first tried on 26 known-good and known-bad inputs, all 26 judged correctly. Raw numbers are in `reports/`.

## Review cases

| Case | Target | Measured |
|---|---|---|
| **1. Calibration, 25%** height | 22.5 mm | 22.5 mm |
| Length and width factor | 1.1547 each | 1.1547 and 1.1547 |
| Triangle volume against section areas, baseline and doubled, including offset and oblique cuts | under 1% | at most 0.0007% |
| **2. Rounded block, 30%**, plate, bar and pad, centre and off-centre: volume drift | under 1% | under 0.000001% |
| Height under the press centre | 21 mm | 21.000 mm |
| Pattern follows the press: shift of the indentation centre per mm of press shift | same direction | bar 0.99, pad 0.85, plate 0.48 |
| Press mirrored to the other side | mirrored shape | equal to 3e-13 mm |
| **3. Left stop, 5 mm gap** | no penetration | closest point stays 0.007 mm short of it |
| Material redistributes, pinned and volume kept | less left, more elsewhere | 1,470 mm³ less left, 1,510 mm³ more on the other sides |
| All sides closed at 2 mm, 30% | refuse with a number | refused: needs 115,160 mm³, room for 95,256 mm³ (84 × 54 × 21) |
| **4. Tilted narrow bar, 15°, up to 50%** | no crossing, inversion, lost thickness | every accepted step passes; thinnest place 8.87 mm |
| Missing triangle | fail volume validation | refused, open edges named |
| Flipped, repeated and collapsed triangles, inside-out block, crossing shells, buried shell, point pushed through | refused | all refused as invalid input |
| **5. Release**, 144 dots, 8 motions on block and pear | at most 0.1 mm | 0 mm |
| Partial recovery, 20% | a visible residual | 1.841 mm |

**The zero residual is by construction.** The model has no history: a pose depends only on where the press is now. Case 5 checks the implementation, not how a real material recovers.

**Bulge at 30% compression**, press at the centre and moved toward +X (outward movement in mm; bar 16 mm and pad 28 mm wide, 5 mm edges; plate 100 mm):

| Press | Left | Right | Front | Back |
|---|---|---|---|---|
| Plate, x = 0 | 8.38 | 8.38 | 9.17 | 9.17 |
| Plate, x = 20 | 8.34 | 7.74 | 8.57 | 8.57 |
| Bar, x = 0 | 2.74 | 2.74 | 4.74 | 4.74 |
| Bar, x = 15 | 1.51 | 4.81 | 4.69 | 4.69 |
| Pad, x = 0 | 2.77 | 2.77 | 4.76 | 4.76 |
| Pad, x = 15 | 1.49 | 4.68 | 4.72 | 4.72 |

The editor plots these along all four sides.

## Refinement

Nine requests at baseline and doubled linear sampling. Largest change: volume 0.15% (the coarser mesh cuts corners of the rounded shape), any length 0.17 mm, any dot 0.22 mm.

## Sweeps and random requests

| Set | Requests | Verified | Refused |
|---|---|---|---|
| 50 sweeps: 10 scalars × 5 set-ups × 101 values, forward and back | 5,050 poses, 10,100 builds | 5,050 | 0 |
| Paired extremes | 360 | 360 | 0 |
| Seeded mixed requests (seed 20240611) | 480 | 479 | 1 numerical failure |

- Forward and backward runs gave identical bits for every value.
- Every sweep pose had its volume and outline measured. Every fifth value (1,050 poses) also got the full independent audit. All accepted extremes and mixed requests got the full audit. Nothing crashed or was skipped.
- Moving a stop from gap 0 to 0.4 mm shifts some points by up to 0.7 mm. The largest step in any sweep was 1.7 mm, at 50% compression between two stops.

**These are observations at the sampled values. They are not a guarantee for values in between.**

## Pear transfer

`scripts/transfer.mjs` loads `fixtures/pear.json` through the public API and repeats the block's motion, with no shape-specific code. All five required motions pass. Section plots: [reports/transfer-sections.svg](reports/transfer-sections.svg).

To find where it breaks, 288 harder motions were tried: 252 passed and 36 ended as numerical failures. The first failure:

| | |
|---|---|
| Fixture | `pear` |
| Parameters | pad, 0° tilt, 45% compression, pinned; left, front and back stops closed |
| Expected | a verified shape, or a refusal with a numeric bound |
| Observed | inverted faces, local volume ratio −0.38 (limit 0) |
| Witness triangles | 1104, 1106, 1137, 1139, 1148, 1150, 1152, 1179 |
| Reproduce | `node scripts/transfer.mjs --repro` |

## Known failures

The method was frozen before the final runs. None of these was removed or relaxed. Seven are replayed on every run from `reports/known-failures.json`; `node scripts/verify.mjs --repro <id>` rebuilds one.

| Situation | What happens |
|---|---|
| Plate at x = −30 mm, tilt 15°, 36% compression and more | Triangles cut into the press edge or fold. Refused. At 36% the 2× finer mesh solves it. |
| Pear between closed left, front and back stops, above 28% under a plate | Folds. Refused. |
| Closed box, 2 mm gaps, 12.7% to 15.4% compression | There is room, but the method cannot fill the corners (it reaches 96.9%). Reported as unresolved, not as impossible. |
| Bar, 15°, with 14 mm of required thickness, 46% | 13.85 mm left. Refused by the check, without a proven bound. |
| Mixed request 123 (pear, tilted plate, stops) | Folds. Refused. |

In two further random batches of 1,650 and 900 requests, 6 of each ended as numerical failures.

### Accepted shapes to view with caution

They pass every geometric check but look unlike what a soft block would do:

- A plate at 50% with 5° tilt and two stops pushes a lip 40 mm past the rest outline, hanging free of the support.
- Asking for 50% volume leaves a strong waist above a pinned base, with a very thin foot at its rim.
- Under a small pad on a curved sample the surface can hang up to 0.95 mm below the press centre. Achieved height is reported separately for this reason.

## Before and after

**Most important defect: a misleading bulge reading.** With the bar on the pear at 30%, the right side was reported as bulging **8.09 mm** while the end moved about half a millimetre. The measure compared the outermost point at each position, and near the tapering end that point sits on the sloping flank. Bulge now follows the surface that faces the side at rest, and reads **0.57 mm**.

| Before | After |
|---|---|
| ![Before](docs/screenshots/before-pear-bulge.png) | ![After](docs/screenshots/after-pear-bulge.png) |

The "Right +X" plot shows it: two false spikes before, a short flat line after.

Other defects found and fixed:

| Found by | Defect | Fix |
|---|---|---|
| Independent verification | A triangle 0.29 mm inside the press edge was labelled verified; the check looked at only four points per triangle | The true deepest point is computed. That pose is now refused. |
| Independent verification | Small volume targets were called impossible although a plain squashed block met them | They are now solved. "Infeasible" is kept for proven bounds. |
| Independent verification | A closed shell hidden inside the block was accepted and counted twice | Refused as invalid input |
| Review | An off-centre plate between two stops threw out 49 mm wings | 33 mm, in line with the centred plate |
| Browser check | Dark speckles on the pressed surface ([before](docs/screenshots/before-press-contact-stipple.png), [after](docs/screenshots/after-press-contact-stipple.png)) | Press drawn with a depth offset |

## Timings

Milliseconds. Baseline mesh: 3,066 points, 6,128 triangles. Doubled: 12,258 points, 24,512 triangles.

| Core, 300 warm edits | p50 | p95 | Worst |
|---|---|---|---|
| Block, baseline: generation | 9.6 | 11.5 | 23.4 |
| Block, baseline: validation | 37.3 | 46.9 | 65.5 |
| Block, doubled: generation | 29.5 | 40.0 | 58.9 |
| Block, doubled: validation | 127.5 | 147.6 | 260.2 |
| Pear, baseline: generation | 9.5 | 11.2 | 23.0 |
| Pear, baseline: validation | 36.8 | 46.5 | 73.8 |

Cold build in a new process, median of 7: block 336 baseline and 839 doubled, pear 450 and 852.

| Editor, two samples shown | Baseline p50 / p95 / worst | Doubled p50 / p95 / worst |
|---|---|---|
| Build both samples, quick checks (300 edits) | 27.9 / 31.5 / 40.6 | 59.3 / 72.0 / 78.4 |
| Drawing until finished (100 draws) | 41.3 / 42.9 / 50.2 | 59.7 / 61.0 / 64.3 |
| Edit to the next browser frame (300 edits) | 99.5 / 107.2 / 116.1 | 159.4 / 170.7 / 192.9 |

Drawing was done by the processor, because this machine has no graphics card. **Not available:** time until light leaves a physical screen, and any figure for a real graphics card.

## Limitations

- The shape comes from a geometric flow map that keeps volume. There is no elastic balance, no material law and no load.
- Layers slide sideways independently. A pinned base does not roll outward onto the support, so bulges overhang it.
- Strain colours are geometric estimates from the surface, not measurements.
- Vertices never enter the press, but flat triangles may cut its rounded edge by up to 0.25 mm. During development this limit was raised from 0.05 mm, because coarse triangles exceeded it. The largest value in the extremes and mixed sets was 0.09 mm, and the observed value is always shown.
- The tilt builds up with travel and is complete at full load. A tilted press would otherwise cut into the resting sample.
- Identical bits hold within one JavaScript engine. Node and Chromium differed by up to 4e-15 mm.
- The core also checks orientation inside the volume. That cannot be read from exported triangles and was not confirmed independently.
- Tested in Chromium only. Firefox, Safari and real graphics cards were not tried.
- Contact outlines follow triangle edges and look stepped on the baseline mesh.

## Reproduce

Commands are in the [README](README.md#check-it-yourself).
