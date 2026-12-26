# Core contract

Shared agreement between the geometry core, the editor and the verification scripts.

## Conventions

- Units: millimetres, degrees at the interface. Right-handed axes: X = length, Y = width, Z = up. Support plane is z = 0. Samples are centred on x = y = 0 in the rest pose.
- Positions are `Float64Array` xyz, triangles are `Uint32Array`, outward orientation is counter-clockwise, signed volume is positive.
- The core (`core/`) is plain ES modules with no DOM, no Three.js, no Node-only imports, no randomness and no clocks. Timings are taken by callers.
- Nothing is clamped silently. An out-of-range request is `invalid-input`, never adjusted.

## Request `smcs.request/1`

```jsonc
{
  "schema": "smcs.request/1",
  "model": "localized",            // "localized" | "calibration" (uniform height cut, equal in-plane factor)
  "compression": 0.30,             // 0..0.5 of the fixture's initial height, measured at the press centre
  "press": {
    "type": "broad",               // "broad" | "bar" | "pad"
    "x": 0, "y": 0,                // press centre, mm, |x| <= 40, |y| <= 25
    "tiltDeg": 0,                  // -15..15, about the Y axis; positive lowers the +X side
    "width": 100,                  // contact width in mm along X (bar: 6..40, pad diameter: 10..50, broad: 60..140)
    "softness": 4                  // edge radius of the press in mm, 1..12 ("corner softness")
  },
  "spread": 0,                     // -1..1 sideways preference: -1 favours X (length), +1 favours Y (width)
  "base": "pinned",                // "pinned" | "slide"
  "stops": {                       // independent vertical side stops; gap is distance from the rest side, mm, 0..40
    "left":  {"enabled": false, "gap": 0},   // -X
    "right": {"enabled": false, "gap": 0},   // +X
    "front": {"enabled": false, "gap": 0},   // -Y
    "back":  {"enabled": false, "gap": 0}    // +Y
  },
  "volume": { "mode": "preserve", "targetRatio": 1 },  // "preserve" | "compressible"; ratio 0.5..1.2 at full load
  "recovery": { "mode": "reversible", "set": 0 },      // "reversible" | "residual"; set 0..0.3 of the stroke is retained on release
  "phase": 1,                      // 0..2: 0 rest, 1 full load, 2 released. Press travel = compression*height*(phase<=1 ? phase : 2-phase)
  "minThickness": 1                // mm, positive thickness the press must leave
}
```

In `preserve` mode `targetRatio` must be 1 (or omitted); anything else is `invalid-input`. Compressible target at a pose is `1 - (1 - targetRatio) * effectivePhase` and is reported.
`defaultRequest(overrides)` merges deeply. `validateRequest(request)` returns `[{path, message}]`.

## Fixture `smcs.fixture/1`

```jsonc
{
  "schema": "smcs.fixture/1", "id": "rounded-block", "name": "Rounded gel block", "units": "mm",
  "mesh": {
    "positions":   {"type": "Float64Array", "data": [...]},
    "indices":     {"type": "Uint32Array",  "data": [...]},
    "materialIds": {"type": "Uint32Array",  "data": [...]},   // persistent per-vertex IDs
    "regionIds":   {"type": "Uint16Array",  "data": [...]}    // per triangle, indexes regions[]
  },
  "regions": [{"id": 0, "name": "top"}, ...],
  "anchors": [{"id": "T-03-05", "materialId": 123, "triangle": 17, "bary": [a,b,c], "group": "top"}],
  "refinement": {"level": 0, "parentTriangles": null | {"type":"Uint32Array","data":[...]}, "parentFixture": null | "id" }
}
```

In memory the mesh fields are the typed arrays themselves; `encode/decode` convert. Generators live in `core/samples.js`:
`createSample(kind, {level})` with `kind` = `rectangular-block` | `rounded-block` | `pear`. Level 0 is baseline; each level doubles linear sampling with recorded parentage; the same anchor IDs exist at each level and are carried by an explicit `rebindAnchors(oldFixture, newFixture)` that returns a rebind table. `damageFixture(fixture, triangleIndex)` drops a triangle for the negative fixture.
`build` must have no branch on the sample kind or id. Everything it needs comes from the mesh.

## Entry point

`import { build, prepare } from './core/index.js'`

- `prepare(fixture)` validates the rest mesh and caches rest data (WeakMap). Throws nothing; returns `{ok, issues, ...}`.
- `build(request, fixture, {validation: "full" | "fast"} = {})` returns a `Result`. Same input gives bit-identical output, independent of call history.

## Result `smcs.result/1`

```jsonc
{
  "schema": "smcs.result/1",
  "status": "ok",                  // "ok" | "infeasible" | "numerical-failure" | "invalid-input"
  "verification": "verified",      // "verified" (all full checks ran and passed) | "unverified" (fast) | "failed"
  "failure": null,                 // or {code, message, bound: null | {name, value, unit, sense: "max"|"min"}, requested: {value, unit}, witnesses: []}
  "checks": [{"id": "closed", "status": "pass|fail|skipped", "observed": n, "limit": n, "unit": "", "witnesses": []}],
  "request": {...}, "fixtureId": "...",
  "pose": {"phase", "direction": "load|release", "travelMm", "effectivePhase", "pressZ", "tiltDeg"},
  "mesh": {positions, indices, restPositions, materialIds, regionIds, regions, boundaryLoops: []},
  "anchors": {ids: [], rest: Float64Array, current: Float64Array, displacement: Float64Array /*xyz*/, magnitude: Float64Array},
  "markedSections": [{"label": "1/4", "restX": -20, "loops": [{rest: Float64Array, current: Float64Array}]}],   // material rings advected with the surface
  "fields": {"displacement": Float64Array /*xyz per vertex*/, "displacementMagnitude": Float64Array, "arealStrain": Float64Array /*per vertex, geometric estimate*/, "maxStretch": Float64Array},
  "contact": {"top": {areaMm2, triangles: Uint32Array, loops: []}, "base": {...}, "left": {...}, ...},   // oriented loops of vertex indices
  "bulge": {"left|right|front|back": {max, z, at:[x,y,z], profile: {along: [], outward: []}}},          // outward movement (mm) of the material facing each side; null where none does
  "requested": {"compression", "heightMm", "volumeMm3", "volumeRatio", ...},
  "achieved":  {"compression", "heightMm", "volumeMm3", "volumeRatio", "volumeErrorPct", "minThicknessMm", "expansionX", "expansionY", "maxDisplacementMm", ...},
  "capacity": {"enclosureMm3": number|null, "openTop": bool, "pressOnlyMm3": number},
  "solver": {"flowScale": n, "iterations": n}
}
```

On failure `mesh` etc. are `null`; the caller keeps its last valid result.

Status meaning: `infeasible` = no shape in the enclosure or thickness limits can satisfy the request, proven by a numeric bound that is reported; `numerical-failure` = not proven impossible, but the solver or a geometry check did not succeed; `unverified` = shape produced but full checks not run.

## Helpers (`core/index.js` re-exports)

`signedVolume(positions, indices)`, `sectionLoops(positions, indices, axis, offset)` returning closed oriented polylines, `sectionArea(loops)`, `volumeFromSections(positions, indices, axis, n)`, `validateMesh(positions, indices)` (closed, manifold, orientation, degenerate, boundary loops with witnesses), `selfIntersections(positions, indices, {limit})`, `measurementRow(result)` and `toCSV(rows)`, `exportSnapshot({request, fixture, result})` and `loadSnapshot(json)` for `smcs.snapshot/1`, `exportComparison({motion, samples, poses})` and `loadComparison(json)` for `smcs.comparison/1`, `sharedMotionRequest(request, fixtureA, fixtureB)` which converts to equal travel in mm, and `pressSurface(request, fixture)` returning `{heightAt(x,y), outline, profile, centre, normal}` so the editor draws exactly the surface used by the core.

## Conventions added while building the core

- `prepare(fixture)` returns `{ok, issues, report, box, height, volume, ...}`. `issues` are failed checks. Beyond `validateMesh` a rest sample must stand on z = 0 (`mesh-on-support`, witnesses: vertices), be one connected surface (`mesh-connected`, witnesses: triangles outside the largest piece) and not cross itself (`mesh-self-intersection`, witnesses: triangle pairs). A shell inside the sample would be counted twice, so hollow samples are refused as well.
- `defaultRequest({press: {type}})` picks the default width of that press (`DEFAULT_WIDTH`); `WIDTH_RANGE` holds the limits. `defaultRequest({model: 'calibration'})` sets `base: 'slide'`. The calibration model accepts only a broad, untilted plate, no stops, no spread and a sliding base; anything else is `invalid-input`. Its plate is an unbounded plane, so press position, width and softness have no effect.
- Tilt grows with travel. At full load it is the requested tilt once compression reaches 5% of the height, and proportionally less below that. A tilted press at zero travel would otherwise cut into the resting sample. `requested.tiltDeg` and `achieved.tiltDeg` (= `pose.tiltDeg`) are separate.
- `pose` also has `shapePhase`, `shapeTravelMm` and `shapeTiltDeg`. They differ from the press values only while a residual set is being kept on release. The compressible target follows `shapePhase`.
- `achieved.compression` and `achieved.heightMm` are measured on the mesh under the press centre. They are `null` when no material is there.
- `achieved.minThicknessMm` is the lowest point of the top surface above the rest contact patch on the support.
- `bulge` follows material, not the outline. A side's material is the rest surface whose outward normal lies within 25° of the side direction. `profile.along` holds 41 fixed rest stations (mm along Y for left/right, along X for front/back); `profile.outward` holds the largest outward movement of that material at each station, or `null` where no material faces the side. `max` is the largest value, `at` its current position and `z` its current height; all three are `null` when nothing faces the side. Behind a stop, `max` can exceed the gap only by the distance that this material rests behind the side.
- `capacity.pressOnlyMm3` is the volume the press leaves without any sideways flow. It is information, not a bound; targets below it run the flow inward (step 8).
- `volume-not-reached` reports `best-volume-reached` (`sense: "max"`) or, for a target below the press-only volume, `smallest-volume-reached` (`sense: "min"`). Both are limits of the model, not proofs.
- `capacity.enclosureMm3` is a number only when all four stops are on and the press covers the enclosure.
- Failed results have `verification: "failed"`. `failure.witnesses` hold triangle indices, vertex indices, vertex pairs (edges), triangle pairs (self-intersection) or rest points (interior orientation, thickness bound), as in the check of the same name.
- `failure.code`: `request`, `mesh-<check>` (invalid-input); `thickness-bound`, `enclosure-bound` (infeasible); `volume-not-reached`, `volume-search`, `check-<id>` (numerical-failure).
- Tolerances: contact patches 0.05 mm (`CONTACT_TOLERANCE`); vertices past press, support or stops 1e-7 mm; pinned base motion 1e-9 mm; volume 1% of target. `press-facets` allows 0.25 mm between a flat triangle's interior and the rounded press edge. The observed value is the true maximum over each triangle to 1e-4 mm: the press surface is convex, so tangent planes bound the depth and pieces that cannot hold the maximum are dropped. The overlap is a mesh resolution effect. A steep tilt with compression above about 35% can exceed the limit at level 0; the pose is then refused and the message says that a finer mesh may resolve it. It does not always: past 45% with 15° tilt a few poses fail at level 1 too.
- Further exports: `encode`, `decode`, `exportFixture`, `loadFixture`, `runComparison({motion, samples, phases})`, `boundingBox`, `sampleKinds`.

## Deformation method (reduced squeeze-flow map)

A continuous map is evaluated at rest vertices, so connectivity is frozen and refinement only changes sampling.

1. **Column height** `S(X,Y)`. The lowest surface above the rest top whose slope stays under 0.5, built on a 1 mm raster and read with a quadratic B-spline. It equals the top wherever that is gentle and runs on smoothly over rounded edges, where the true top drops with unbounded slope at the silhouette. `ζ = z / S`.
2. **Press** `D(x,y)`: tilted plane inside the contact outline plus `d²/(2·softness)` at distance `d` outside it. The drawn press has circular edges of the same radius and never dips below D. Material follows a wider curve `D* ≤ D` that stays on the plane 0.8 mm past the outline and then rises with a larger radius that grows with travel, like soft material hanging from an edge.
3. **Flow potential** φ on a fixed cell grid (about 2.5 mm) over the footprint plus an 11-cell margin: `div(A grad φ) − κφ = −q`, φ = 0 on the outer border. `q = ln(S/h')` under the press. `A` holds the sideways preference and grows with the square of the remaining height, so material leaves a tilted gap at its open end. It saturates at twice its value under the press centre, so an uncovered end does not draw the whole sample out through itself. κ acts only where the press does not hold the top and lets it rise. Solved directly (banded Cholesky): no tolerance, no history.
4. **Stops in the flow.** If the free outflow at a stopped side would exceed 2.5 times its gap, the conductance past that side is cut until it does not (at most four solves, always from the same start). A gap of zero closes the side completely. Behind a closed side the field continues as a mirror image, so material slides along the stop as fast as the material next to it.
5. **Sideways move.** Points are carried along the stationary velocity `w = −A grad φ` for a time `s·g(ζ)` (Runge–Kutta, quadratic B-spline velocity). Following a flow instead of adding a displacement keeps layers from folding, and it reproduces uniform compression exactly in the limit of a wide plate. `g` is a parabola from zero on a pinned base to its maximum at 65% height, or nearly uniform with a mild barrel on a sliding base. The top is drawn in from the widest layer by at most about a quarter of the pressed height; for longer travel the layers move on together, which keeps rims from turning over. The rise `R = exp(∫κφ dt)` is collected on the way.
6. **Stops on the surface.** On the side facing a stop the move saturates smoothly at the gap. The movement lost there fades out over 24 mm or more of the material behind it. No point can pass the stop.
7. **Height** `z' = ζ · smin(S·R, D*(x',y'))`, evaluated at the moved position, so vertices never enter the press. The width of the smooth minimum is 60% of the travel and vanishes with it.
8. **Volume.** One scalar flow time `s` multiplies steps 5 and the rise, and is root-found so that the signed volume of the actual mesh equals the target to 1e-8. `s = 0` is the volume the press alone leaves. The velocity is normalised so that `s = 1` refills the missing volume to first order; `solver.flowScale` near 1 therefore means an easy pose, and large values mean a crowded one. A pinned base, press contact and stops are not moved by this correction. Targets above the rest volume add a uniform source.
9. **Densification.** A target below the press-only volume needs denser material. The flow then runs inward and `solver.flowScale` is negative. Its source is even over the sample, so all columns narrow alike and keep their height: contact is held, a pinned base stays, and nothing moves toward a stop. A pinned sample gets a waist. The shape is continuous through `s = 0`.

Rest is reproduced exactly at zero travel. The map has no history except the explicit residual-set option.

Known limits of the method: layers move sideways independently, so there is no elastic balance and no load. The base outline of a pinned sample does not grow by rolling onto the support. Material pushed past the low edge of a strongly tilted plate can fold there; the orientation checks then refuse the pose as `numerical-failure`. So does the pear between closed left, front and back stops above 28% compression. A touch that displaces less than 0.01% of the volume and falls between flow cells drives no flow; its volume error is reported as it is.
