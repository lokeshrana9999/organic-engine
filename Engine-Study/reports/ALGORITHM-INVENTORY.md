# Algorithm inventory

Reusable parts, where they live, what they promise and where they stop. Paths are relative to `experiments/work/` (copies of `projects/`). Evidence labels are defined in IMPLEMENTATION-AUDIT.md. Unless marked otherwise, contracts are [C] and limits are [C] or [S].

**Reuse grades.** A: usable now through a public API. B: needs a small extraction or an adapter. C: worth reading, not worth lifting.

## 1. Address and detail

| Part | Source | Contract | Assumes | Limits | Grade |
|---|---|---|---|---|---|
| Permanent leaf address | `bot/src/core/restmap.js:42` `RestMap`, `:121` `evaluateRest` | `(u,v)` to rest millimetres and slopes | One midrib, two margins | No periodic direction | B |
| Relief layers | `bot/src/core/layers.js:107` `evaluateLayer`, `:156` `stackLayers` | Height, slope and mask at any address, no mesh needed | Rest coordinates in mm | Module-level, not in the public index | B |
| Relief as a height map | `bot/src/core/shading.js` `bakeShadingDetail` | `h(u,abs(v))` grid for each half | Layers set to `carrier: "shading"` | Bilinear sampling outside. I used this for every relief test and it works [O] | A |
| Vein networks | `bot/src/core/veins.js:59` `generateNetwork`, `curves.js:182` | Paths with stable IDs, parents, widths | Pinnate branching | One pattern family | B |
| Junction blend | `bot/src/core/curves.js:6` | `h = (sum h^p)^(1/p)`, p = 6. Overshoot at most `n^(1/6)` | Same-sign heights | None that matter | A |
| Landmark transfer | `bot/src/core/recipe.js:52`, `warp.js:9` | Moves layers between outlines; reports ambiguous and clipped areas | Monotone landmark pairs | Leaves only | B |
| Surface-distance strokes | `clay/src/core/support.js:538` `distanceField`, `:429` `tracePath` | Distance along the surface, exact on the support triangles | Manifold mesh | Approximate behind holes | A |
| Persistent anchors | `clay/src/core/anchors.js:8` | Face plus integer weights over 8,192; same ID at every level | Coarse mesh is fixed | Coarse edit invalidates anchors | A |

## 2. Carriers: spines, sections, sheets

| Part | Source | Contract | Assumes | Limits | Grade |
|---|---|---|---|---|---|
| Route with length lock | `duct/core/curve.js:10` `makeSpline`, `:126` `solveLength` | C2 spline through two handles, exact arc length | Two fixed ends | Two handles only; bulge can flip side when locked [S] | A |
| Twist-free frames | `duct/core/curve.js:185` `transportStep`, `:200` | Double reflection, closing angle reported | No reversed tangents | None that matter | A |
| Perimeter-held sections | `duct/core/section.js:117`, `:132` `scaleTo` | Closed cubic spline of 96 points, perimeter exact by quadrature | One closed loop | Tight corners give `unverified` | A |
| Length-exact strip | `leaf/core/spine.js:11` `advance`, `:259` | Chain of constant-rate arcs, length cannot change | Sections stay square to the spine | Steep crossings read as stretch | A |
| Wrap route | `leaf/core/spine.js:71` `solveRoute` | Tangent approach, geodesic contact, free exit | A `branch` object with `foot`, `clearance`, frames | `build` constructs its own branch (`leaf/core/index.js:43`), so none can be injected | B |
| Margin response | `leaf/core/measure.js:13` `solveLifts` | Opens cup and curl to respect clearance and stretch | Same branch | Reports achieved against requested | B |
| Petal stack | `bud/src/core/field.js:269` to `:647`, `fit.js:297` `solveRings` | Every petal is a height over a shared ring profile; spacing solved from the inside out | Rotational arrangement | Rings only | B |
| Thickness from a mid-surface | `bud/src/core/mesh.js` `thicken`, `leaf/core/blade.js` `buildSurface` | Closed solid, front and back faces paired | Thin compared with bend radius | Folds thin the wall [S] | B |

## 3. Joining

| Part | Source | Contract | Assumes | Limits | Grade |
|---|---|---|---|---|---|
| Loop correspondence | `socket/src/core/correspondence.js:49` `matchLoops` | Monotone match between unequal counts, seam aware | Two ordered loops, seam marks | One hole, one tube | A |
| Transition rings | `socket/src/core/bind.js:83` `bind` | Steps such as 48, 53, 59, 64; listed extraordinary vertices | Clean ring structure on the tube | Adaptive meshes break it [O] | A |
| Fillet and tangent column | `socket/src/core/shape.js:42` `solveColumn` | True circular fillet, then a cubic along the tube's tangent | Aperture frame | Bend no tighter than the radius | B |
| Anchor falloff | `socket/src/core/generate.js:19` | `1 - S((s/blend)^p)`, exactly 0 beyond the blend | A station on every vertex | None that matter | A |
| Solid wall | `socket/src/core/solid.js:8` | Closed offset shell, measured thickness | Offset smaller than bend radius | Refused otherwise | A |
| Named flange adapters | `duct/core/flange.js`, listed in `duct/docs/API.md` | Every repair is explicit: resample, reverse, twist | Planar loops | No surface blend | B |

**Same idea, five versions.** Each product protects a fixed region with its own ramp: botanical `baseProtection` (5 mm fade), clay `mask` over `protectWidth`, bud attachment strip, leaf `sectionFade` (14 mm after the pin), and socket falloff. A framework needs one shared operator. The socket version is the best base because "held" is exactly zero, confirmed on a foreign mesh [O].

## 4. Bulk deformation

| Part | Source | Contract | Assumes | Limits | Grade |
|---|---|---|---|---|---|
| Squeeze flow | `soft/core/flow.js:176`, `deform.js:52` `createMap` | Continuous map of space, volume held to 1e-8 | Closed, single, bulky solid standing on z = 0 | Not for sheets, shells or hollow bodies [O] | B |
| Honest volume limits | `soft/core/build.js` | `infeasible` only with a proven number | As above | Other misses are `numerical-failure` | A as a pattern |

## 5. Meshes and refinement

| Part | Source | Contract | Limits | Grade |
|---|---|---|---|---|
| Adaptive bisection | `clay/src/core/refine.js:252` `refineAdaptive` | Works with any surface function and size field; no cracks | Anchors stop at 1/8,192 | A |
| Smooth limit surface | `clay/src/core/surface.js:165` | Exact position and normal at any anchor | **Moves imported vertices.** Needs the inverse fit in COMPATIBILITY-REPORT [O] | A with adapter |
| Attribute transfer and parent maps | `clay/src/core/transfer.js:7`, `:68` | Relation between any two bindings | Same coarse mesh | A |
| Feature-fitted mesh | `bot/src/core/align.js:88` | Edges follow vein feet, so shading is clean | Flat rest coordinates | B |

## 6. Checking

| Part | Source | Contract | Limits | Grade |
|---|---|---|---|---|
| Exact contact inspector | `gasket/src/inspect/index.js` `inspect` | Exact signs with BigInt fallback; allowed and forbidden material pairs | Tolerant contact is not a class; resting shapes read as faults [O] | A |
| Continuous motion check | `gasket/src/inspect/interval.js:29` | Certifies every instant of declared linear motion | Path must be linear, or bounded by a known deviation | A |
| Relief fold test | `bot/src/core/checks.js:181` `checkFold` | Compares height with bend radius; names the layer | Needs base curvature | B |
| Stretch | `leaf/core/measure.js:86` | Principal stretch on the continuous strip, independent of mesh | Spine-and-section shapes | B |
| Petal crossings and gaps | `bud/src/core/collide.js` | Bounding-box trees, distances | Sampled gaps | B |
| Passage probe | `socket/src/core/validate.js` `probe` | One open route from end to end | Needs ring centroids; false alarm on adaptive meshes [O] | B |
| Signed clearance to a duct | `duct/core/checks.js:31` `pointInDuct`, `:229` `meshBoxClearance` | Exact on the mesh | Box obstacles | B |
| Which lock is to blame | `duct/core/explain.js` | Releases one lock at a time and reports what helps | One lock at a time | A as a pattern |

## 7. Shared contract ideas worth keeping

- Refuse, never clamp. All eight do this.
- Requested and achieved values are separate.
- Statuses have the same four meanings but different names: `ok` or `valid`, `infeasible`, `numerical-failure` (socket writes `numerical_failure`), and `unverified`.
- Failures carry witnesses: vertex, triangle, layer or petal IDs.
- Connectivity is frozen during a drag; rebinding is explicit.
