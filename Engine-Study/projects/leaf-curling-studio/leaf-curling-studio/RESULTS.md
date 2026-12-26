# Results

Measured 24 December 2026 on an Intel Xeon 2.30 GHz (4 cores, 15.7 GB), Node
22.24.0, Chrome 159 with software rendering and no GPU. Dimensions and limits
are software test targets, nothing more.

| Command | Result | Time |
| --- | --- | --- |
| `npm run verify` | 229 of 229 checks pass | 136 s |
| `npm run transfer` | 13 of 13 checks pass | 26 s |
| `node tools/browser-check.mjs --edits 300` | 38 of 38 checks pass, console clear | about 1 min |

Every number below comes from `verify/measure.mjs`, which reads exported
triangles after a JSON round trip. It has its own section cutting, branch
distance, stretch and crossing code, and it notices all six faults planted in a
good mesh.

## Review cases

| Case | Target | Measured |
| --- | --- | --- |
| 1. 90° wrap, contact arc, spine and both edges | under 1% error | 0.005% at baseline, 0.0013% at double sampling (22.461 mm against 22.462 mm) |
| 1. Six offset cuts, both wrap directions | under 1% | 0.005% |
| 1. Approach + contact + exit against 160 mm | adds up | within 0.0011 mm |
| 1. 10 mm marks | stay in place | within 0.0011 mm |
| 2. 180° wrap, 25 mm loose end | leaves on the requested side | leaves below, heading back to the root; straight to the tip |
| 2. Raise wrap on a 20 mm branch | shortage shown, pose kept | refused from 212° (length allows 211.68°); shortage right to 3e-7 mm; the 211° pose is kept |
| 3. Mirror, reverse, undo | same length, span, tip; edges swap | mirror 0 mm difference; reversed arc within 1e-5 mm; undo restores the exact digests |
| 3. Root position | 0.001 mm | 1.4e-17 mm at worst across all sampled shapes |
| 4. Curled edge clips, spine clears | conflict found | edge 1.300 mm inside, core reports 1.299 mm |
| 4. Branch moved through the blade | conflict or unresolved | conflict in all three passes; two harmless moves read clear |
| 5. Curved, tapered, oval branch | see below | accepted at 150° wrap |

Switching from following to free posing moves the leaf 0 mm.

## Transfer branch

Yaw 10°, tilt 8°, oval 0.7, taper 0.05, bend 0.005/mm, wrap 150°.

| Measure | Baseline | Double sampling |
| --- | --- | --- |
| Back clearance, minimum | -0.0103 mm | -0.0028 mm |
| Front clearance, minimum | 0.589 mm | 0.597 mm |
| Largest stretch, middle of the thickness | 8.65% | 8.88% |
| Largest stretch, front face | 12.9% | 15.8% |
| Contact, tangent point to tangent point | 65.98 to 96.84 mm | 65.99 to 96.84 mm |

The negative clearance is flat triangles sagging into a round surface. The
tolerance is 0.02 mm.

The blade adjusts by opening its cup to almost flat over the sharp side of the
oval. With that response switched off (`strain: 'hold'`) this same fixture is
the first unsupported bend:

- expected stretch at most 12%, observed 15.9% at 74.3 mm, 11.3 mm right of the spine
- triangle ids 14801, 14901, 14905
- `node verify/repro.mjs verify/out/transfer/1-fixture-as-given-hold.json`

First failures when one value changes and the rest of the fixture stays (wrap and bend rising from 0, oval falling from 1):

| Setting | Wrap | Branch bend | Oval ratio |
| --- | --- | --- | --- |
| `hold` | 24° | 0 | 0.78 |
| `relax` | 34° | 0.0105/mm | 0.59 |

With `relax`, wraps from 38° to 94° are refused and 96° upward is accepted.
That gap is real: contact then ends on the sharp side of the oval, where the
right margin has to lift while the leaf is still twisting. Independent stretch
in the gap is at least 13.4%.

## Sweeps, extremes and random requests

29 sweeps of 101 values, run forward and back, gave identical shapes both ways.
Every accepted shape was measured independently and none was contradicted.

| Set | ok | infeasible | numerical failure | unverified | skipped |
| --- | --- | --- | --- | --- | --- |
| Forward sweeps, pairs and random together | 2968 | 1014 | 187 | 0 | 0 |
| Corner pairs (840) | 228 | 477 | 135 | 0 | 0 |
| Random mixed, seed 20260 (400) | 203 | 170 | 27 | 0 | 0 |

Worst among accepted shapes: clearance -0.0108 mm, stretch 11.37%. 268 accepted
sweep values were rebuilt at double sampling and no verdict changed.

**Open cases**

- *187 numerical failures.* The approach solver did not converge. They come from
  extreme middle bends (beyond about -167°), branches turned end-on to the leaf,
  and extreme pairs. They are reported as numerical failures, not as impossible.
- *4 conservative refusals.* The core sees a local stretch peak just over 12%
  that triangle averages do not. The pose is refused although it may be usable.
- *One transition stays unresolved.* A leaf that already touches the branch can
  never be proven clear while the branch moves.

## Defects found and fixed

| Found by | Before | After |
| --- | --- | --- |
| Independent clearance | The transfer pose passed with facets 0.0296 mm inside the branch, past the 0.02 mm tolerance. Only vertices were tested. | Stations doubled to 320, facets tested too: 0.0103 mm. A mesh too coarse to tell now reads `unverified`. |
| Double sampling | The stretch verdict changed with mesh density: wrap 60° read 8.7%, then 14.0%. | Stretch is evaluated on the continuous strip. 0 of 268 verdicts change. |
| Bad-file tests | Snapshots with fractional indices or missing regions loaded. | Refused with a reason. |
| Browser review | A refused pose could be hidden behind the leaf or branch. | Red outline drawn through everything, with a label at the conflict. |
| Editor build | Undo then redo could lose the last valid pose of a drag; free posing did not start after a failed follow. | Each undo step keeps its own valid pose. |

The transfer script first ran against a frozen core and failed. The first two
fixes above followed, then everything was run again. The final core has SHA-256
`27f56b6b178d0784428a051bfcaa4949c2b434004be2713a01553da8d8356cb2`, which
`npm run transfer` prints.

Three checks were rewritten during that work. The "no gaps in the wrap range"
check became one that confirms refused wraps by independent stretch. Stretch
refusals that triangles cannot confirm are now counted as conservative rather
than as failures, and the transfer check allows them within 5% of the limit.
Agreement on transfer stretch is now judged at double sampling. No clearance,
length or arc tolerance was changed.

## Speed

Baseline mesh: 8,346 vertices, 16,688 triangles. Double sampling: 32,050 and
64,096. Cold first build in a fresh process: 49 ms typical, 75 ms worst of 10.

| 300 warm edits, ms | p50 | p95 | worst |
| --- | --- | --- | --- |
| Node, mixed edits: generation | 9.3 | 22.5 | 35.6 |
| Node, mixed edits: validation | 7.4 | 11.6 | 35.0 |
| Node, mixed edits: whole edit | 17.2 | 31.9 | 50.5 |
| Browser, wrap edits: generation | 3.6 | 5.0 | 7.3 |
| Browser, wrap edits: validation | 4.7 | 6.4 | 16.7 |
| Browser: draw call, main thread | 4.9 | 6.7 | 8.1 |
| Browser: input to next frame after drawing | 80.8 | 103.3 | 132.5 |

The last row is dominated by software rendering. Timing on a real graphics card
was not available, and neither was true on-screen presentation time.

## Sampled or guaranteed

- **Exact:** closed and oriented mesh, frozen connectivity and ids, same input
  giving the same output, on the shapes built.
- **Bounded:** a transition reported `clear` for a still leaf and a rigid branch.
- **Sampled only:** clearance, stretch and crossings on accepted poses, and
  everything between two values of a sweep. Self-crossing was tested on every
  fifth sweep value and on all pairs and random requests.
- **Not tested:** Firefox, Safari, touch input, real GPUs.

`maxStretch` limits the middle of the blade's thickness. The faces go higher, as
the transfer table shows.
