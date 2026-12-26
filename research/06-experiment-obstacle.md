# Experiment 2: a general obstacle for the leaf (plan step 6)

**Sections up to "Tests" describe the first build. An independent check found faults in it; "Second round" at the end has the fixes and the marks that hold now.**

Started 2026-12-26 on commit 879e826 plus the uncommitted files of this task. Every number comes from the run named next to it.

## What was built

- `src/solvers/leaf/`: the study's leaf solver in TypeScript. It asks its neighbour only for `clearance`, `foot` and `facetError`.
- `carrierObstacle(carrier, { edge })` in `obstacle.ts` turns a tube or bulk carrier into an Obstacle.
- `makeLeaf(spec, obstacle)` returns a `LeafCarrier` with charts front, back, left, right, root and tip.

Two things the study took from its round branch had to be replaced:

- **First guess.** It used the branch's centreline. Now 36 lines of sight are walked by clearance, and the one that just grazes the obstacle is the first guess.
- **Wrap angle.** It was counted around the branch's axis. An obstacle may offer `axis(p)`, and then it still is. Without one it is the turning of the contact normal along the route. The two agree on straight stems and differ on bent or tapered ones: up to 2.10 mm in the leaf's shape over 408 tapered and bent branches (see "Second round"; an earlier version of this line gave 0.070 mm, which was one branch).

Left out of the port: free posing, pose blending, sequences, snapshots and the transition check.

## Baseline

- The study's own numbers for a flattened stem (`Engine-Study/reports/RELATIONSHIP-MATRIX.md`, row 16): 1.62 mm deep at aspect 1.4 with the stem taken as a circle, 0.95 mm as an oval.
- The study's build time here, before other jobs loaded the machine (scratch run `base.mjs`, 40 warm builds): median 8.8 ms on the default round branch, 16.3 ms on a bent, tapered one.

## The adapter alone

Scratch run `obs.ts`: 400 points per shape against a cloud of 108,180 surface points; `nan.ts`: 20,000 points per shape.

| Shape | Table cells | Point and normal off the carrier, at most | Wrong nearest point | No answer |
|---|---|---|---|---|
| round tube | 186 | 1.4e-7 | 0 of 400 | 0 of 400 |
| tube, aspect 2.4 | 146 | 8.2e-7 | 0 of 400 | 0 of 20,000 |
| bent, tapered, twisted tube | 267 | 9.3e-7 | 0 of 400 | 0 of 400 |
| ellipsoid | 128 | 2.9e-7 | 0 of 400 | 0 of 20,000 |
| bent two-section body | 196 | 5.0e-7 | 0 of 400 | 0 of 20,000 |

An earlier version took Newton steps in (u, v) and gave no answer at 16 of 60,000 points, all beside a pole. Steps worked out from the surface's own curvature removed all of them.

## Against the study, round branches

Run: `node test/solvers/leaf/run.ts study`. 200 seeded round branches, tapered and bent; 176 are `ok` in the study.

- 176 of 176 within 1e-6 mm at every face point, worst 9.7e-9 mm.
- Refusals agree, except one route that runs off the end of the branch. A general obstacle has no "end" to run off, so that leaf is `ok` here.
- This engine's own tubes: cylinder 1.0e-10 mm, cone 1.8e-11 mm.
- **One miss in an earlier set.** Of 172 `ok` cases drawn by the scratch run `try.ts`, one (number 82) was 6.1e-6 mm off. The study does not repeat itself there either: a margin lift found by 16 halvings flips by one step. How small a push it takes differs by case: 1e-11 mm here (`c82.ts`), other sizes in "Second round".

## Depth on a flattened stem

Run: `node test/solvers/leaf/run.ts depth`. Straight stem with the girth of a circle of the given radius; blade 200 mm, 24 mm wide, wrap 120 degrees. Distances in mm, negative is inside. "Solver" includes the middle of the lattice's flat facets. "Second search" measures the leaf's exact faces with code that shares nothing with the solver (`measurer` in `setup.ts`).

| Girth radius | Aspect | Long axis to root line, deg | Status | Least distance, solver | Least distance, second search | Drift | Checker, leaf edge 0.5, stem edge 1 | Checker depth |
|---|---|---|---|---|---|---|---|---|
| 18 | 1 | 0 | ok | -0.00262 | -0.00000 | 6.0e-8 | resting, valid true  | 0.00150 |
| 18 | 1 | 45 | ok | -0.00262 | -0.00000 | 6.0e-8 | resting, valid true  | 0.00151 |
| 18 | 1 | 90 | ok | -0.00262 | -0.00000 | 6.0e-8 | resting, valid true  | 0.00150 |
| 18 | 1.4 | 0 | ok | -0.00457 | -0.00064 | 2.3e-4 | resting, valid true  | 0.00254 |
| 18 | 1.4 | 45 | ok | -0.00461 | -0.00034 | 3.5e-4 | resting, valid true  | 0.00254 |
| 18 | 1.4 | 90 | ok | -0.00434 | -0.00000 | 2.2e-4 | resting, valid true  | 0.00222 |
| 18 | 2.4 | 0 | ok | -0.01081 | -0.00082 | 8.1e-4 | resting, valid true  | 0.00544 |
| 18 | 2.4 | 45 | ok | -0.01093 | -0.00143 | 1.4e-3 | resting, valid true  | 0.00533 |
| 18 | 2.4 | 90 | ok | -0.00999 | -0.00000 | 7.1e-4 | resting, valid true  | 0.00424 |
| 14 | 1 | 0 | ok | -0.00334 | -0.00008 | 7.7e-8 | resting, valid true  | 0.00182 |
| 14 | 1 | 45 | ok | -0.00334 | -0.00008 | 7.7e-8 | resting, valid true  | 0.00182 |
| 14 | 1 | 90 | ok | -0.00334 | -0.00008 | 7.7e-8 | resting, valid true  | 0.00182 |
| 14 | 1.4 | 0 | ok | -0.00578 | -0.00056 | 2.9e-4 | resting, valid true  | 0.00297 |
| 14 | 1.4 | 45 | ok | -0.00583 | -0.00045 | 4.4e-4 | resting, valid true  | 0.00305 |
| 14 | 1.4 | 90 | ok | -0.00549 | 0.00000 | 2.8e-4 | resting, valid true  | 0.00209 |
| 14 | 2.4 | 0 | infeasible: The blade would bend to a radius of 3.6 mm at 82.3 mm. | | | | | |
| 14 | 2.4 | 45 | infeasible: The blade would bend to a radius of 3.6 mm at 73.9 mm. | | | | | |
| 14 | 2.4 | 90 | infeasible: The blade would bend to a radius of 3.6 mm at 60.2 mm. | | | | | |

The girth radius 18 was chosen after working out that at 14 and aspect 2.4 the stem's edge is tighter than the leaf's default 4 mm bend limit. Those three rows are refusals and have no depth.

## Control: the stem 1 mm further up into the same leaf

| Aspect | Second search | Checker | Depth, at least |
|---|---|---|---|
| 1 | -0.99949 | fault, not valid | 0.99963 |
| 1.4 | -1.00000 | fault, not valid | 0.99987 |
| 2.4 | -1.00000 | fault, not valid | 1.00012 |

## Mesh density

Same run, aspect 2.4, leaf and stem at the same edge. The shape itself rests; facets of a coarse mesh cut into the stem. `carrierObstacle(stem, { edge })` lifts the leaf by enough to prevent that.

| Edge, mm | Edge not told | Edge told | Lift |
|---|---|---|---|
| 0.5 | resting, 0.00546 | apart, valid | 0.0087 |
| 1 | resting, 0.01836 | apart, valid | 0.0347 |
| 1.5 | **fault, 0.03745** | apart, valid | 0.0780 |
| 2 | **fault, 0.07305** | apart, valid | 0.1387 |

So a leaf on a tight stem reads "resting" only on meshes of about 1 mm or finer. At 1.5 mm it is either a fault or visibly free.

## 200 seeded cases

Run: `node test/solvers/leaf/run.ts seeded`. Generator: `test/solvers/leaf/cases.ts`, written before the solver was tried on it. Four in five are bent, tapered, twisted tubes of aspect 1 to 2.4, the rest bulk bodies.

- Not converged: 0 of 200.
- 157 `ok`, 23 refused as bend-too-tight, 20 refused as overstretched.
- Deepest `ok` leaf: 0.01847 mm in the middle of a lattice facet, 0.01206 mm on the exact faces.
- The checker judged the first 40 `ok` leaves (edges 0.5 and 1): 38 valid. Seeds 2 and 44 came out **unresolved**: depth between 0.0042 and 0.0288 mm, and between 0.0038 and 0.0248 mm, "not settled within the work limit". With the obstacle told the edge both are apart and valid.

## Time

Run: `node test/solvers/leaf/run.ts time`, 100 warm builds each, ms. Other jobs were running on the machine, so times vary between runs.

| | Least | Median | p95 |
|---|---|---|---|
| leaf, aspect 1 | 12.8 | 18.6 | 24.1 |
| leaf, aspect 1.4 | 13.2 | 17.2 | 23.5 |
| leaf, aspect 2.4 | 14.2 | 17.5 | 25.3 |
| obstacle for that stem, once | 4.3 to 5.6 | 5.6 to 8.6 | 7.4 to 11.8 |
| the study's round build, same loop | 9.2 | 12.7 | 17.6 |
| 49 bent stems and bulk bodies, middle time of 12 each | 11.2 | 16.9 | 24.1 |

The slowest of the 49 took 38.4 ms, over the limit. Under much heavier load, before the last speed-up, medians of 39 to 95 ms were seen.

## Marks

| Mark | Result |
|---|---|
| At most 0.02 mm deep at aspect 1, 1.4, 2.4 | met at girth radius 18: 0.0109 at most. At 14 and aspect 2.4 the leaf is refused, not measured |
| Warm build under 30 ms | met on the three stems, also at p95; one of 49 bent supports is known to exceed it |
| Study's answers to 1e-6 mm on round branches | met on 176 of 176 in `run.ts`; 171 of 172 in the earlier set, where the study itself jumps |
| Stem moved 1 mm reads as a fault | met |
| Stop when over 10% fail to converge | not reached: 0% |

## Tests

`node --test test/solvers/leaf/leaf.test.ts test/solvers/leaf/obstacle.test.ts`: exit 0, 23 tests, 0 failed. The first run of the same command failed 5 of 23: the tests' own closest-point search divided by zero at a pole. Fixed in `setup.ts`; no limit was changed.
`npm run -s typecheck`: exit 0.

# Second round: what the independent check found

Same commit, uncommitted files. Scripts named here are in the scratchpad folder `fix06`, or `verify06` for the checker's own. Every finding was reproduced first (`fix06/repro.ts`, `before.log`).

## Findings and fixes

| Finding | Before | Cause and fix | After |
|---|---|---|---|
| `ok` with a shoot through the blade | 20 of 24 `ok` leaves in `repro.ts` deeper than 0.02 mm, up to 1.0 mm | Only the lattice's points and facet middles were looked at. `skin.ts` now covers the whole exact skin: each cell is shown clear by distance or tangent plane, or cut in four | 0 of 5 `ok` leaves; the others are refused (`after-final.log`) |
| Throws at the blade's edge | 4 of 4 tried cases | u rounded to -1.1e-16; clamped | ordinary refusals |
| `across` 10 gives NaN | `unverified`, NaN shape | 5 columns do not divide 24 steps; refused as invalid input. A shape that is not finite is never returned | refused |
| Wrong nearest point on a 40-turn coil | 28 of 150, by up to 2.49 mm | Too few starts per turn, and other turns were ruled out too early. Starts now follow the turning of the axis, and a stretch is skipped only when it cannot be closer. Past 8192 starts the support is refused | 0 of 150 |

A clip that only shows between stations is retried once with margins that look at every step of the section. If it stays, the leaf is refused as `numerical-failure`, code `clip-between-stations`: the shape is bad, but a finer one might do.

**How hard the new check was tried.** `fix06/hunt.ts`: 150 seeded shoots, radius 0.25 to 2 mm, random place and slant, blades 16 to 60 mm wide. 45 `ok`; a dense look at their exact skin found none deeper than 0.0184 mm. 11 ended `unverified`.

**What it rests on.**
- `carrierObstacle` answers a new question, `elsewhere(p, within)`: how far is the closest *other* stretch of the support. The contract's Obstacle cannot be asked that. Without it the support is taken to be one smooth body, and a second stretch hidden beside a contact could be missed.
- Where a support curves towards the leaf, twice the curving seen at the corners of a cell is allowed for. That is an allowance, not a proof.

## Round branches against the study

`verify06/round2.ts 700` (`fix06/round2.log`).

| | `ok` in the study | Over 1e-6 mm | Of these, the study's own shape is over 0.02 mm deep |
|---|---|---|---|
| Plain cylinders | 462 | 5 | 2 |
| Tapered and bent, with `axis` | 408 | 5 | 5 |
| Tapered and bent, contract only | 408 | 408, by up to 2.10 mm | - |

- **Seven departures are on purpose** (`fix06/seven.ts`): cylinders 257 and 312, bent 46, 312, 371, 426 and 623. The study's shapes there cut 0.021 to 0.071 mm deep on the exact skin. Four now get a clear leaf, 0.013 to 0.018 mm from the study's; three are refused.
- **Three cylinders (67, 577, 591) miss by 2.6e-5, 7.8e-6 and 1.6e-5 mm**, one halving step of a margin's lift (`fix06/flip.ts`, `c577.ts`). With margins held rigid all three agree to 5e-10 mm. The study makes the very same jump by itself: 67 when the root moves 3e-10 mm in x, 591 when the radius changes by 1e-11 mm, 577 when the cup changes by 1e-8 degrees. A finer search would leave the study's numbers everywhere; keeping its 16 halvings leaves these. The mark is **not met**.
- Four bent branches keep their shape but read `unverified`: past the end of the study's branch its closest point is not at the distance it gives, so nothing can be shown there.
- `run.ts study`: 176 of 176 within 1e-6 mm, worst 9.7e-9 mm.
- **The wrap angle means something else without `axis`:** the turning of the contact normal instead of the angle around the stem. On tapered or bent stems that is a different leaf, not a rounding matter.

## Depth, both faces

`node test/solvers/leaf/run.ts depth`:

| Girth radius | Aspect | Long axis to root line, deg | Face | Status | Least distance, solver | Least distance, second search | Drift | Checker, leaf edge 0.5, stem edge 1 | Checker depth |
|---|---|---|---|---|---|---|---|---|---|
| 18 | 1 | 0 | back | ok | -0.00262 | -0.00000 | 6.0e-8 | resting, valid true  | 0.00150 |
| 18 | 1 | 0 | front | ok | -0.00308 | -0.00173 | 6.0e-8 | resting, valid true  | 0.00212 |
| 18 | 1 | 45 | back | ok | -0.00262 | -0.00000 | 6.0e-8 | resting, valid true  | 0.00151 |
| 18 | 1 | 45 | front | ok | -0.00308 | -0.00173 | 6.0e-8 | resting, valid true  | 0.00212 |
| 18 | 1 | 90 | back | ok | -0.00262 | -0.00000 | 6.0e-8 | resting, valid true  | 0.00150 |
| 18 | 1 | 90 | front | ok | -0.00308 | -0.00173 | 6.0e-8 | resting, valid true  | 0.00212 |
| 18 | 1.4 | 0 | back | ok | -0.00455 | -0.00064 | 2.3e-4 | resting, valid true  | 0.00254 |
| 18 | 1.4 | 0 | front | ok | -0.00478 | -0.00118 | 2.3e-4 | resting, valid true  | 0.00319 |
| 18 | 1.4 | 45 | back | ok | -0.00461 | -0.00034 | 3.5e-4 | resting, valid true  | 0.00254 |
| 18 | 1.4 | 45 | front | ok | -0.00487 | -0.00196 | 5.3e-4 | resting, valid true  | 0.00294 |
| 18 | 1.4 | 90 | back | ok | -0.00434 | -0.00000 | 2.2e-4 | resting, valid true  | 0.00222 |
| 18 | 1.4 | 90 | front | ok | -0.00484 | -0.00110 | 2.2e-4 | resting, valid true  | 0.00321 |
| 18 | 2.4 | 0 | back | ok | -0.01081 | -0.00082 | 8.1e-4 | resting, valid true  | 0.00544 |
| 18 | 2.4 | 0 | front | ok | -0.01081 | -0.00325 | 8.1e-4 | unresolved, valid false depth lies between 0.00665506770378857 and 0.025950057681188462 mm, not settled within the work limit | 0.00666 |
| 18 | 2.4 | 45 | back | ok | -0.01093 | -0.00143 | 1.4e-3 | resting, valid true  | 0.00533 |
| 18 | 2.4 | 45 | front | ok | -0.01078 | -0.00376 | 4.2e-3 | resting, valid true  | 0.00499 |
| 18 | 2.4 | 90 | back | ok | -0.00999 | -0.00000 | 7.1e-4 | resting, valid true  | 0.00424 |
| 18 | 2.4 | 90 | front | ok | -0.01064 | -0.00307 | 7.1e-4 | resting, valid true  | 0.00638 |
| 14 | 1 | 0 | back | ok | -0.00334 | -0.00008 | 7.7e-8 | resting, valid true  | 0.00182 |
| 14 | 1 | 0 | front | ok | -0.00386 | -0.00123 | 7.7e-8 | resting, valid true  | 0.00237 |
| 14 | 1 | 45 | back | ok | -0.00334 | -0.00008 | 7.7e-8 | resting, valid true  | 0.00182 |
| 14 | 1 | 45 | front | ok | -0.00386 | -0.00123 | 7.7e-8 | resting, valid true  | 0.00237 |
| 14 | 1 | 90 | back | ok | -0.00334 | -0.00008 | 7.7e-8 | resting, valid true  | 0.00182 |
| 14 | 1 | 90 | front | ok | -0.00386 | -0.00123 | 7.7e-8 | resting, valid true  | 0.00237 |
| 14 | 1.4 | 0 | back | ok | -0.00578 | -0.00056 | 2.9e-4 | resting, valid true  | 0.00297 |
| 14 | 1.4 | 0 | front | ok | -0.00599 | -0.00131 | 2.9e-4 | resting, valid true  | 0.00401 |
| 14 | 1.4 | 45 | back | ok | -0.00582 | -0.00045 | 4.4e-4 | resting, valid true  | 0.00305 |
| 14 | 1.4 | 45 | front | ok | -0.00589 | -0.00318 | 6.6e-4 | resting, valid true  | 0.00367 |
| 14 | 1.4 | 90 | back | ok | -0.00549 | 0.00000 | 2.8e-4 | resting, valid true  | 0.00209 |
| 14 | 1.4 | 90 | front | ok | -0.00607 | -0.00272 | 2.8e-4 | resting, valid true  | 0.00473 |
| 14 | 2.4 | 0 | back | infeasible: The blade would bend to a radius of 3.6 mm at 82.3 mm. | | | | | |
| 14 | 2.4 | 0 | front | infeasible: The blade would bend to a radius of 3.6 mm at 82.3 mm. | | | | | |
| 14 | 2.4 | 45 | back | infeasible: The blade would bend to a radius of 3.6 mm at 73.9 mm. | | | | | |
| 14 | 2.4 | 45 | front | infeasible: The blade would bend to a radius of 3.9 mm at 90.0 mm. | | | | | |
| 14 | 2.4 | 90 | back | infeasible: The blade would bend to a radius of 3.6 mm at 60.2 mm. | | | | | |
| 14 | 2.4 | 90 | front | infeasible: The blade would bend to a radius of 3.6 mm at 60.2 mm. | | | | | |
| 25 | 1 | 0 | back | ok | -0.00191 | -0.00021 | 4.3e-8 | resting, valid true  | 0.00111 |
| 25 | 1 | 0 | front | ok | -0.00240 | -0.00056 | 4.3e-8 | resting, valid true  | 0.00169 |
| 25 | 1 | 45 | back | ok | -0.00191 | -0.00021 | 4.3e-8 | resting, valid true  | 0.00111 |
| 25 | 1 | 45 | front | ok | -0.00240 | -0.00056 | 4.3e-8 | resting, valid true  | 0.00169 |
| 25 | 1 | 90 | back | ok | -0.00191 | -0.00021 | 4.3e-8 | resting, valid true  | 0.00111 |
| 25 | 1 | 90 | front | ok | -0.00240 | -0.00056 | 4.3e-8 | resting, valid true  | 0.00169 |
| 25 | 1.4 | 0 | back | ok | -0.00327 | -0.00017 | 1.7e-4 | resting, valid true  | 0.00191 |
| 25 | 1.4 | 0 | front | ok | -0.00361 | -0.00065 | 1.7e-4 | resting, valid true  | 0.00248 |
| 25 | 1.4 | 45 | back | ok | -0.00333 | -0.00025 | 2.5e-4 | resting, valid true  | 0.00195 |
| 25 | 1.4 | 45 | front | ok | -0.00355 | -0.00124 | 3.9e-4 | resting, valid true  | 0.00231 |
| 25 | 1.4 | 90 | back | ok | -0.00317 | 0.00000 | 1.7e-4 | resting, valid true  | 0.00177 |
| 25 | 1.4 | 90 | front | ok | -0.00365 | -0.00093 | 1.7e-4 | resting, valid true  | 0.00245 |
| 25 | 2.4 | 0 | back | ok | -0.00801 | -0.00060 | 6.0e-4 | resting, valid true  | 0.00424 |
| 25 | 2.4 | 0 | front | ok | -0.00801 | -0.00147 | 6.0e-4 | unresolved, valid false depth lies between 0.0050796938794537595 and 0.022397272354404515 mm, not settled within the work limit | 0.00508 |
| 25 | 2.4 | 45 | back | ok | -0.00816 | -0.00106 | 1.1e-3 | resting, valid true  | 0.00423 |
| 25 | 2.4 | 45 | front | ok | -0.00821 | -0.00544 | 3.0e-3 | resting, valid true  | 0.00442 |
| 25 | 2.4 | 90 | back | ok | -0.00749 | 0.00001 | 5.4e-4 | resting, valid true  | 0.00325 |
| 25 | 2.4 | 90 | front | ok | -0.00814 | -0.00207 | 5.4e-4 | resting, valid true  | 0.00502 |

The default stem of the study, 14 mm, cannot be used at aspect 2.4 with the default 4 mm bend limit: all six of these leaves are refused. **At aspect 2.4 the depth mark holds for stems of about 18 mm girth radius and up.**

`verify06/marks.ts` on the fixed solver, against its analytic ellipse: 62 leaves `ok`, 4 refused as bend-too-tight. Deepest exact skin 0.0078 mm, solver's own reading 0.0180 mm. The checker calls 60 resting and valid, at most 0.0100 mm. Two front-face leaves at aspect 2.4 (radius 18 and 25) stay **unresolved**: the checker's upper bound is 0.026 mm. All 50 controls with the stem moved 1 mm are faults.

## Seeded cases

`verify06/seeds.ts 200 0 45`: 0 of 200 not converged; 163 `ok`, 20 overstretched, 14 bend-too-tight, 3 length-shortage. Deepest exact skin 0.0181 mm. The checker left 1 of the first 45 unresolved (seed 39).

## Time

`fix06/time4.ts`, last run, 60 warm builds each, ms, medians. The solver before the fixes and the study's round build ran in the same loop. The study's build took 9.9 to 12.0, close to what it takes on a quiet machine.

| Face | Blade, mm | Now | p95 | Before the fixes | Times the study's build |
|---|---|---|---|---|---|
| back | 160 | 22.3 to 23.7 | 33.2 to 37.1 | 17.7 to 18.2 | 2.0 to 2.1 |
| back | 210 | 18.1 to 19.1 | 28.3 to 29.0 | 14.0 to 15.9 | 1.8 to 1.9 |
| front | 160 | **30.7 to 31.4** | 43.8 to 46.1 | 30.1 to 30.7 | 2.6 to 2.9 |
| front | 210 | 24.4 to 26.8 | 33.8 to 37.6 | 23.9 to 24.0 | 2.5 to 2.6 |

So looking at the whole skin costs 3 to 6 ms on the back face. The 30 ms mark holds for medians except on the front face of a 160 mm blade, which was already over it; the first round only timed the back face. When other jobs slowed the study's build to 15 to 20 ms, the medians were 28 to 54 ms (`time-h.log`).

## Marks now

| Mark | Result |
|---|---|
| At most 0.02 mm deep at aspect 1, 1.4, 2.4 | met by measurement on every leaf that is made. Two of them are unresolved for the checker |
| Warm build under 30 ms | **not met** on the front face of a 160 mm blade (median 31), met elsewhere by the median, not by p95 |
| Study's answers to 1e-6 mm on round branches | **not met**: 3 of 870 by a halving step, 7 on purpose |
| Stem moved 1 mm reads as a fault | met, 50 of 50 |
| Stop when over 10% fail to converge | not reached: 0 of 200 |

## Tests, second round

- `node --test test/solvers/leaf/leaf.test.ts test/solvers/leaf/obstacle.test.ts`: exit 1, 30 run, 1 failed ("elsewhere finds the other stretch..."). The test expected distances guessed for a straight arm; the spline bows out. It now measures both arms itself.
- `node --test test/solvers/leaf/obstacle.test.ts`: exit 0, 12 run, 0 failed. Only that test file had changed in between.
- `npm run -s typecheck`: exit 0.
