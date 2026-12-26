# Implementation audit

**Evidence labels, used in all eight reports**

- **[O]** direct observation: I ran it here and measured or looked at the result.
- **[S]** shipped claim: stated in a product's README, RESULTS or contract.
- **[C]** code inspection.
- **[H]** hypothesis, not tested.

**Setup.** Windows 11, i7-11800H, Node 24.19.0, headless Chromium 161 with software WebGL2 inside the sandbox. The products' own results were recorded on Linux with Node 22. Originals in `projects/` were not changed; everything ran in copies under `experiments/work/{bot,clay,duct,bud,gasket,leaf,socket,soft}`. Paths below such as `bot/src/core/checks.js` are relative to `experiments/work/`.

**Reproduce**

| What | Command, from `experiments/` after `source tools/env.sh` |
|---|---|
| Baseline integrity | `node tools/baseline.mjs check` |
| All 27 shipped suites | `node tools/run-suites.mjs` (about 25 min, 4 parallel) |
| Self-test of my measuring library | `node lib/geo-selftest.mjs` (8 of 8) |
| Fresh-seed acceptance audit | `node probes/accept-audit.mjs [product]` |
| Browser sessions | `cd pw; node drive-<product>.mjs` |

## 1. Summary

| Product | Does what it says? | Most important weakness found here |
|---|---|---|
| Botanical Surface Sculptor | Yes [O] | Open sheet with no thickness; needs a dense mesh (50,811 vertices [S]) |
| Clay Workbench | Mostly | **Returns `ok` for a surface that passes through itself** [O] |
| Duct Routing Studio | Yes [O] | Boolean-like joints are not built; the cover only touches the outlet |
| Flower Bud Simulator | Yes [O] | Motion safety is sampled; one test depends on machine speed |
| Gasket Closure Bench | Yes [O] | **Refused request leaves a large "Contact closed" verdict on screen** [O] |
| Leaf Curling Studio | Yes [O] | Knows one analytic branch and nothing else in the scene |
| Socket Designer | Yes [O] | Tube must be made of clean rings; needs its own server |
| Soft Compression Studio | Yes, for bulk solids [O] | Accepts a hollow tube and thins its wall silently [O] |

## 2. Shipped suites, rerun

26 of 27 commands exited 0 [O]. Logs: `experiments/logs/suites/`.

| Product | Result here | Matches shipped numbers? |
|---|---|---|
| Botanical | unit 62/62, self-test 39/39, transfer 26/26, verify 811 pass, 1 skipped | yes |
| Clay | unit 115/115, verify 129/129, reach 3/3, budget 35 pass + 1 unverified, sweep 15/15, transfer 1002/1002 | yes |
| Duct | verify 525/525, transfer 36/36 | yes |
| Bud | review, transfer, sweeps exit 0; **unit 39 of 40** | one failure, below |
| Gasket | unit 193/193, verify 1,968 cases with 0 false passes and 12 unresolved, transfer 6/6 | yes |
| Leaf | verify 229/229, transfer 13/13 | yes |
| Socket | unit 63/63, verify 8,396 attempts with 0 failures, transfer 2,792 with 0 failures | yes |
| Soft | unit 48/48, verify 230/230, transfer exit 0 with the same first failure | yes |

**The one failure.** `bud/tests/verify.test.mjs:173` asserts that a check finishes in under 8,000 ms of wall-clock time. It took 8,772 ms with four suites in parallel and 746 ms alone [O]. This is a flaky timing test, not a geometry fault.

The shipped benchmark and browser suites were not run. I used my own browser harness instead.

## 3. Are accepted results really valid?

I sent new random requests to seven cores and tested every accepted mesh with my own triangle-crossing code, which shares nothing with the products [O].

| Core | Requests | Accepted | Contradicted by my test |
|---|---|---|---|
| Botanical | 40 | 40 | 0 |
| Clay, default scene | 60 | 50 | 0 |
| Duct, planar routes | 300 | 145 | 0 |
| Bud, 3 random petals edited | 40 | 40 | 0 (petal against petal) |
| Leaf | 250 | 137 | 0, deepest penetration 0.0175 mm against a 0.02 limit |
| Socket | 160 | 116 | 0 |
| Soft | 150 | 149 | 0, volume error under 1e-8 |
| **Total** | **1,000** | **677** | **0** |

Limits: these are samples. Clay passed here only because its default scene is broad and nearly flat. A targeted test broke it (section 5).

## 4. Reliability of the test suites

- **Strong.** All eight measure exported triangles with separate code, keep negative controls, and record earlier failures. Gasket and Soft list what they cannot solve. My independent tests agree with them.
- **Shared blind spot.** Each suite tests its own family of shapes. None feeds in another product's output. Every serious problem I found came from doing that.
- **Clay.** The sweep checks "own topology, budget and edge" on the small scene. No case covers one component meeting itself. The README does say self-contact is tested only between declared pairs [S], but the status is still `ok`.
- **Loose word "verified".** Soft reports `ok` for shapes its own RESULTS calls unlike a soft block [S].
- **Wall-clock assertions** make the bud suite depend on load.

## 5. Product by product

### Botanical Surface Sculptor
- **Real behaviour.** `build()` evaluates a closed-form base surface at each `(u,v)` address and adds a height along the normal (`bot/src/core/build.js:30`, `surface.js:69`) [C]. Detail never depends on neighbouring vertices.
- **Extremes [O].** Tip curl 180°, cupping 60° and arch 60° together stay "Checked". Adding 5 mm waviness with 8 waves gives "Built, not fully checked" and hatches the wave crests (`screenshots/bot/04-all-extremes.png`).
- **Painting [O].** A mouse stroke across veins is kept and re-fitted (`screenshots/bot/06-painted.png`).
- **Failure cases.** Folding is refused by comparing relief with the bend radius, not only by looking for turned triangles (`checks.js:181`) [C]. This is the check clay lacks.

### Clay Workbench
- **Real behaviour.** Strokes use distance measured along the surface, so a fold's hidden side is untouched [S]; refinement is local, which the wire view confirms (`screenshots/clay/03-wire.png`) [O].
- **Defect [O].** On the shipped `fixtures/transfer-sleeve.json`, one groove of radius 0.45 gives:

  | Strength | Status | Self-crossings, my count |
  |---|---|---|
  | 0.3 | ok | 0 |
  | 0.5 | ok | 14 |
  | 0.8 | ok | 450 |
  | 1.4 | ok | 957 |

  Reproduce: `node probes/clay-selfcross.mjs`. The groove tip comes out of the far wall in `screenshots/combos/clay-groove-through-wall.png`. Cause: contact is probed between components or declared pairs only (`clay/src/core/build.js:258`) [C]. The gasket inspector finds the same fault, with 421 crossings against my 419 on a lighter mesh.
- **Odd but legal [O].** Strength 0.5 with a 0.11 radius ring makes two free-standing tubes, status "Valid" (`screenshots/clay/04-deep-stamp.png`).

### Duct Routing Studio
- **Review steps [O].** All seven behave as described. Length 8 is refused, and self-crossing is drawn in red over the last valid duct (`screenshots/duct/06-step.png`).
- **Extremes [O].** Aspect 12 at station .60 is accepted: perimeter holds at 4.000 while area falls to 0.300 from 1.273 (`screenshots/duct/08-aspect-12.png`). Roundness 0.25 at aspect 12, and aspect 0.2, are refused as too tight for the section spline. Outlet twist of 180° is refused.
- **Input is strict [O].** Handles off the vertical plane were `unsupported` in 299 of 300 of my first random requests, because the transported seam then misses the outlet mark and needs a named adapter.

### Flower Bud Simulator
- **Opening and closing [O].** Fully closed and open poses are clean (`screenshots/bud/01-closed.png`, `04-open.png`). From above, the closed tip shows a visible swirl opening (`02-closed-overhead.png`), which RESULTS admits.
- **Status timing [O].** The badge reads "OK" while "Checking the motion" is still running. The badge covers the pose only.
- **Motion.** `scanMotion` samples and bisects (`bud/src/core/motion.js:5`) [C]. It does not cover the time between samples. Experiment E8 closes that gap.

### Gasket Closure Bench
- **Hairline [O].** Approach 0.49995 reads "Open", with 2,028 gaps smaller than the measuring uncertainty.
- **Misleading stale verdict [O].** Skew 45° is refused with a banner, but the right panel still says **Contact closed** with every figure and no mark that it belongs to the previous mesh (`screenshots/gasket/03-skew45.png`). Socket handles the same moment well: it labels its table "last valid mesh" (`screenshots/socket/03-length-45.png`).
- **Generality [O].** The inspector accepts any indexed mesh. This made it the most reusable product.

### Leaf Curling Studio
- **Wrap 270° [O]** is refused for self-crossing with a one-click stop at 213.1° (`screenshots/leaf/02-wrap270.png`).
- **Requested against achieved [O].** Edge curl of 150° is accepted in contact, with "gets 29.6°" shown beside the slider. A pose can work while giving a fifth of what was asked.
- **Free posing [O].** Tip bend 270° is refused with two reasons, minimum radius and self-crossing.

### Socket Designer
- **Extremes [O].** Side bias 12 is accepted with drift under 0.001%. Lengths 14 and 45 are refused. The 45 mm message names the kink (73.9° against 40°) and the vertices.
- **Confusing message [O].** The same refusal also reads "Passage blocked, observed 0 triangles across the route". The route probe failed; nothing is in the way.
- **Hosting [O].** Under a plain static server the editor fails with a 404 for `catalog.json`, because `socket/server.js` generates it.

### Soft Material Compression Studio
- **Presets [O].** All 19 load. Values match RESULTS, for example 1.155 for both factors in calibration.
- **Stale values [O].** After a refused preset, "last valid" can come from a different preset. Travel then reads 7.50 requested and 9.00 achieved (`screenshots/soft/12-preset.png`). It is labelled, but easy to misread.
- **Thin and hollow input [O].** See COMPATIBILITY-REPORT, conflict 6.

## 6. Speed here

Warm builds in Node, milliseconds, idle machine, `node probes/platform.mjs` [O].

| Core | p50 | p95 |
|---|---|---|
| Duct edit | 6.6 | 9.9 |
| Leaf build | 6.9 | 12 |
| Socket edit | 16.5 | 32.6 |
| Soft build | 50 | 57 |
| Bud pose | 82 | 96 |
| Gasket inspection, 10k triangles | 105 | 149 |
| Botanical frozen edit | 125 | 135 |
| Botanical cold build | 520 | 530 |

I did not get a valid clay figure: my loop hit its cache. The shipped number is 864 ms per 40k commit [S].

**Across platforms [O].** Shipped Linux snapshots rebuild here exactly for botanical and for three of six bud files. The other three bud files differ by up to 1.5e-11 mm, and leaf by 1.4e-14 mm. Hashes of positions are therefore not portable; tolerances are.
