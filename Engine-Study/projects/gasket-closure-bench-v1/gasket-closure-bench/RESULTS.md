# Results

Recorded on 24 and 25 December 2026. Machine: Intel Xeon at 2.10 GHz, 4 cores, 15.7 GB, Linux, Node 22.24.0, headless Chrome with software rendering. Raw data is in `results/` and `transfer/transfer-report.json`.

## Summary

| Check | Result |
|---|---|
| Known verdicts, fault library | 41 of 41 match (32 meshes, 9 motions) |
| Full verification run | 1,968 cases: 0 false passes, 0 failures, 12 unresolved, 393 infeasible requests, 0 numerical failures, 0 skipped |
| Transfer meshes | 6 of 6 match, 0 false passes |
| Unit and regression tests | 193 of 193 pass |
| Browser check | 82 of 82 pass, console clear, no request left the machine |

A false pass is `closed` for a seam that is not closed, or a motion called clear that contains a crossing. False passes were found during development. They are listed below, fixed, and kept as regression tests.

## Unresolved cases

These 12 are counted apart, not as passes.

- **Ten turned meshes.** After an arbitrary rotation, rounding moves coordinates by about 1e-17. Two sides with different triangle cuts are then no longer exactly coplanar, so exact contact cannot be certified. Seven of these are closed seams, two are faults based on coplanar contact, one is a line contact. Sides with matching cuts stay `closed` when turned.
- **Two motions** (`taper-close-bounded`, `skew-closed`) for which only a deviation bound is known. Contact inside that band cannot be certified.

One further sweep pose, crown 26 on the flat fixture, is correctly `unresolved`: its contact narrows to a single point.

## Variants (416 cases)

Scale 100x and 0.01x, reversed triangle order, renumbered materials, swapped sides, perturbed cuts, a refined side B, and equal against unequal tessellation all give the expected verdict. There were no false alarms.

## Measurements from triangles

`scripts/verify.mjs` reads the exported JSON again, cuts plane sections with its own code at regular and offset stations, and compares them with the inspector and with a separately written closed form. All 11 poses hold on three meshes each.

Contact width follows whole mesh columns, so it approaches the closed form only at first order. Missing contact area in du²:

| Pose | Baseline | Double sampling | Finer band |
|---|---|---|---|
| End leak by taper | 0.0083 | 0.0044 | 0.0023 |
| Curved, unequal | 0.0142 | 0.0054 | 0.0025 |
| Flat, closed | 0.0044 | 0.0044 | 0.0044 |

The flat closed pose does not improve, because no new column falls inside the contact zone. The meshed contact is always narrower than the closed form, never wider. For the end leak, coverage is 0.750 at baseline and 0.8125 at double sampling, so the break location also depends on mesh spacing.

## Sweeps (sampled observations)

Each of approach, skew, taper, crown and offset was swept over 101 values on both fixtures, plus 120 paired extremes, 260 seeded mixed requests and 80 planted defects.

| Closed | Open | Fault | Unresolved | Infeasible | False pass | False alarm |
|---|---|---|---|---|---|---|
| 553 | 499 | 24 | 1 | 393 | 0 | 0 |

The way back gives bitwise equal positions in all 10 sweeps, so it was not inspected a second time. Samples say nothing about the values between them.

## Continuous motions (certified under the stated motion)

Nine of 11 generator motions are certified for the full interval, including approach from open to closed on the flat and curved fixtures. First contact is found at 0.500000 (closed form 0.5) and with taper at 0.187500 (0.1875). Skew, and motions with very many contact changes, are only bounded.

## Timing

Default mesh: 5,120 vertices and 10,240 triangles.

| Milliseconds | p50 | p95 | Worst | Runs |
|---|---|---|---|---|
| Cold build, flat | 15.5 | 17.2 | 17.2 | 9 new processes |
| Cold build, curved | 16.4 | 18.5 | 18.5 | 9 new processes |
| Generation, warm edits, flat | 1.2 | 3.3 | 6.1 | 300 |
| Validation, warm edits, flat | 76 | 113 | 133 | 300 |
| Validation, warm edits, curved | 66 | 97 | 131 | 300 |
| Validation, 40,960 triangles | 312 | 403 | 405 | 30 |
| Interval check, approach 0.3 to 0.7 | 1,359 | 1,431 | 1,431 | 5 |
| Browser: draw submission | 0.7 | 1.1 | 2.1 | 300 |
| Browser: measured presentation | 33 | 43 | 51 | 300 |
| Browser: edit to verdict | 164 | 221 | 252 | 300 |

Draw and presentation used software rendering and do not stand for a graphics card. GPU timings are unavailable.

## Transfer

`transfer/generate-transfer.mjs` shares only the file format with the main generator. It builds a gasket around a rounded 90 degree corner on a 20 degree cover, with a wavy mating sheet, irregular triangles, other material IDs and an arbitrary placement. `transfer/run-transfer.mjs` loads the files through the public API without shape-specific branches.

| Case | Expected and observed | Defect found along the seam |
|---|---|---|
| Closed | closed | none |
| Corner defect 0.012 wide, mesh spacing 0.065 | open | 0.6523 to 0.6643 |
| The same at 100x | open | the same place |
| Gap of 5e-7 at the corner | open | 0.548 to 0.768 |
| The same, measured mode | unresolved | |
| Local crossing | fault | 0.6523 to 0.6643 |

No transfer case has failed. The first full run came after the generator was finished. The inspector was corrected afterwards for the defects below, and the transfer set was run again.

## Failures found and fixed

### First failure in review

- Fixture: two coincident sheets, materials 1 and 2, identical frames, linear motion, with the pair both allowed and forbidden.
- Expected `fault` (`forbidden-pair`). Observed `allowed-contact` on [0, 1]. First witness: triangles 0 and 8.
- Cause: the motion check ignored `forbiddenPairs`.
- Reproduce the fixed case: `node --test --test-name-pattern="forbiddenPairs" test/unit/regression-interval.test.js`

### False passes found by the independent reviewer

| Defect | Before | After |
|---|---|---|
| Motion check ignored forbidden pairs | allowed contact | fault |
| Motion check accepted an invalid policy | clear | unresolved |
| Part wholly inside another solid during a motion | clear | fault |
| An end edge 4e-6 long hid a real channel | closed | open |
| Debris inside a body with a missing back triangle | closed | unresolved |

The reviewer also fixed six kinds of false alarm or wrong evidence. The tests are `test/unit/regression-*.test.js`.

### Found by the verification run

| Defect | Before | After |
|---|---|---|
| Overlap thinner than rounding counted as a whole contact triangle | coverage 0.9375 at curved taper value 60 | 0.9167, equal to the measured sections |
| Leaks in turned meshes with unequal cuts | unresolved in 5 fixtures | open, with a route |

The first entry in the verification log, `finite-strip-curved20/side-b-split`, was a defect of the test itself. `results/failure-log.json` keeps all 25 entries with their causes. 13 were defects of the checks, which were corrected after seeing the result. No expected verdict in the fault library was changed.

### Most important defect seen in the renders

An open mesh was shown with the cursor in the middle of the seam. For the thin end leak the section therefore read "Opening 0: the surfaces meet here" beside the verdict Open, which suggests a closed joint.

- Before: cursor at s 0.5000, opening 0 (`results/screenshots/06-end-leak-before.png`)
- After: a new mesh opens at its largest break, s 0.9800, opening 0.0100 du (`results/screenshots/06-end-leak.png`)

An earlier defect of the same kind: an approach of 0.49995 was displayed as 0.5000, so a gap of 2e-6 looked like exact first contact. All digits are now shown.

## Known limits

- The generator flattens the rounded fronts at the mating plane. This is geometry, not an elastic material model, and nothing bulges sideways.
- The leak search covers the sealing surfaces between the declared ends. A hole elsewhere in a body does not prevent `closed`, but adds the note `open-mesh`.
- Declarations are trusted. A wrong material, side or seam span in the file is not detected as such.
- Exact contact needs exactly coincident surfaces. Real scans or rounded exports will usually read open or unresolved, not closed.
- Unjoined triangle lists read as fault. A seam that forms a closed ring is not supported.
- Clearances, contact widths and the tests for parts lying inside other parts use rounded arithmetic. They can lead away from `closed`, but cannot replace the exact checks for it. Debris inside a body that itself has holes can be missed.
- Large sheets sliding or passing through each other take about 6 to 10 s in the motion check at 12,000 triangles.
- The studio was run in Chrome on Linux only. The scripts are written for Windows and macOS as well, but have not been run there.
