# Build contract (method + data + module boundaries)

Read `docs/BRIEF.md` first; it is the requirement. This file fixes how the parts fit together.
Everything runs in the cloud container. No external assets or services. ES modules, plain JS (JSDoc types), Node 22, no runtime npm dependencies (three is vendored).

## Layout and ownership
```
src/core/        numerical core. No DOM, no three, no node: imports. Entry: src/core/index.js
src/editor/      Three.js editor (index.html at repo root loads it). Imports only src/core/index.js and vendor/three
verify/          independent Node verifier. MUST NOT import anything from src/. Reads snapshot JSON only
examples/        generated JSON (requests, snapshots, sequence, negative fixture, transfer fixture)
scripts/         generators, sweeps, benchmarks, browser test, standalone bundler, static server
tests/           node:test suites
results/         machine-readable outputs that RESULTS.md quotes
```

## Units and coordinates
Right-handed, **z up**, design units `mm`, angles in **degrees** in requests, radians internally. Seconds only in schedule playback. Opening `o` in [0,1] in the API (UI shows %). 0 = closed bud, 1 = open.

## Geometry method (artist-directed geometric approximation)
Midsurface of each petal is a grid (s along spine, v across). The half-plane at azimuth phi has coordinates (rho,z).
1. **Spine**: pitch angle theta(s) from the vertical. (rho,z) = integral of (sin theta, cos theta) ds, so spine length is exact by construction. theta blends between a closed egg profile (belly, then in toward a narrow tip tube of small radius) and an open, recurved profile. The first `attachLength` mm has a theta that never depends on opening: the attachment strip is fixed in space, bit for bit.
2. **Section**: tangent angle psi(s,v) of the section relative to the ring surface; (arc, normal offset) = integral of (cos psi, sin psi) dv and dphi = d(arc)/rho_actual. Width is exact by construction. psi is the sum of overlap tilt + cup + edge roll + contact correction.
3. **Overlap order inside a ring** is a pinwheel: the normal offset grows as k*(phi-phi_i), so neighbours sit k*2pi/n apart along the normal wherever they overlap. k = k0/sqrt(1-(k0/rho)^2), k0 = n(t+c)/(2pi). It is real space: k0 < rho is a genuine feasibility limit. `overlapDirection` (+1/-1) flips it. Local pair exceptions override the pinwheel.
4. **Rings** nest: apexes at different heights, inner rings shorter, every ring has its own progress p_k(o).
5. **Oval base**: base radius is a function r(phi), and the profile varies with phi; petals sample the shared field so neighbours still nest. No shape-specific branch; a circle is the case a=b.
6. **Contact fit**: from the attachment strip outward, petals are fitted by moving their normal-offset field (and re-integrating so lengths hold) until every ordered overlapping pair is at least (t_i+t_j)/2 + clearance apart in the half-plane slices. Smooth corrections, bounded by an explicit budget. When the budget or space runs out the state is `infeasible`, with witnesses. Never clamp quietly, never weld.
7. **Apex lean**: a height-dependent horizontal shear (injective, so it cannot create crossings) moves the small tip holes of the rings out of line so the centre is covered from above.
8. A pose is a pure function of (request, opening). Always solved from the authored pose, never warm started from the last pose. This is what makes the return to the bud reproducible.
9. **Exact check**: after fitting, triangle-triangle crossing tests on the finite-thickness surfaces decide `ok`. The fit alone never declares success.
10. **Reachability**: closing/opening is a sweep. `scanMotion` samples it, bisects the first failure, and reports the stop, the pair that blocks and whether the endpoint looked clear although the path was blocked.

The method may be refined where the numbers demand it. Record every departure in `docs/METHOD.md`.

## Request (JSON)
```jsonc
{
  "version": 1, "units": "mm", "name": "default-flower",
  "base": { "radiusX": 7, "radiusY": 7, "height": 4 },      // rounded receptacle
  "clearance": 0.06,
  "resolution": { "along": 20, "across": 8, "rim": 3 },      // doubled for the refinement check
  "apexLean": { "amount": 1.2, "direction": 0 },
  "rings": [ {                                              // index 0 = outermost
      "id": "R0", "count": 5, "radius": 6.4, "angularOffset": 0, "attachAngle": 35,
      "overlapDirection": 1,
      "petal": { "length": 42, "width": 21, "thickness": 0.5, "baseWidth": 7, "attachLength": 2.5, "taper": 1 },
      "closed": { ... }, "open": { ... },                   // named profile parameters (belly radius, apex height, open angle, recurve...)
      "schedule": { "start": 0, "duration": 0.7, "easing": "smooth" }   // linear|smooth|easeIn|easeOut
  } ],
  "petals": {                                               // sparse per-petal overrides, keyed by persistent id "R0P0"
      "R2P3": { "lengthScale": 1.2, "widthScale": 1, "thickness": 0.5, "sideBias": 0, "cup": 0, "edgeRoll": 0, "tipCurl": 40, "azimuthShift": 0 }
  },
  "orderExceptions": [ { "above": "R0P1", "below": "R0P2", "sMin": 0, "sMax": 1 } ],   // normalised along-spine interval
  "fit": { "enabled": true, "maxOffset": 4, "iterations": 60 },
  "opening": 1
}
```
Ranges: lengthScale and widthScale 0.7–1.3, thickness 0.2–1 mm. Out-of-range or malformed input returns `status:"invalid"` with field paths; it is never clamped. `cup`, `edgeRoll`, `tipCurl` are degrees (sign documented: + tip curl is toward the axis), `sideBias` in [-1,1].

## Core API (`src/core/index.js`)
- `build(request, fixture?) -> Result`. `fixture` is an optional partial request deep-merged over `request` (arrays replaced, `petals` merged by id). Pure, deterministic, no globals.
- `prepare(request)` -> reusable state with connectivity, ids and rest data; `solve(prepared, {opening, petals?, ...}) -> Result` reuses connectivity (the warm edit path). Any edit that does not change counts or resolution keeps connectivity frozen (same `connectivityHash`). Changing a count needs `rebind(prepared, newRequest) -> {prepared, idMap}` with explicit old->new petal, vertex-block and triangle-block mapping; `solve` refuses it with `status:"invalid"`, code `REBUILD_REQUIRED`.
- `scanMotion(prepared, {from, to, samples, maxStep?, onProgress?}) -> {samples:[{opening,status,minGap,...}], firstFailure, achieved, endpointClear, pathBlocked}`
- `checkCrossings(result, {pairs?})`, `pairReport(result, idA, idB)` -> verdict `separate | edge-touching | overlapping-in-projection | crossing` with min distance and projection axis.
- `coverage(result, {targetRadius, samples, directions})` -> visible fraction from above and six oblique directions, separate from contact.
- `orderReport(prepared|request)` -> pair list `{above, below, source:"ring"|"nesting"|"exception"}` and `conflicts` (cycles among petals that share an area, with that area).
- `measure(result)` -> per petal: requested and achieved spine length, mid width, area, min/mean/max thickness, drift %, min gap and neighbour.
- `toSnapshot(result) -> plain JSON`, `loadSnapshot(json) -> Result-like` (validates version, types, index ranges; throws typed errors), `createHistory()`-style undo is the editor's job.
- `defaultRequest()`, `twoPetalRequest()`, `schema` metadata (ranges, units, labels) for building the UI.

`Result`:
```jsonc
{ "status": "ok|infeasible|numerical-failure|unverified|invalid",
  "messages": [ { "code": "TIP_TRAPPED", "text": "...", "ids": ["R1P2","R0P1"], "at": {"s":0.9,"point":[x,y,z]}, "expected": 0.56, "observed": 0.31 } ],
  "requested": {...}, "achieved": {...},          // kept apart, with units
  "mesh": { "positions": Float64Array, "restPositions": Float64Array, "indices": Uint32Array, "triangleMaterial": Uint16Array, "connectivityHash": "..." },
  "materials": [ {"id":1,"name":"inner-face"}, {"id":2,"name":"outer-face"}, {"id":3,"name":"margin"}, {"id":4,"name":"tip"}, {"id":5,"name":"attachment"}, {"id":6,"name":"base"} ],
  "petals": [ { "id":"R0P0", "ring":"R0", "index":0, "vertexStart","vertexCount","indexStart","indexCount",
               "anchorVertices":[...], "tipVertices":[...], "leftMargin":[...], "rightMargin":[...], "spineVertices":{"inner":[...],"outer":[...]},
               "boundaryLoops":[{"name":"outline","oriented":true,"vertices":[...]}], "regions":{...}, "parent": null } ],
  "base": { vertexStart, vertexCount, indexStart, indexCount },
  "timings": { "generateMs", "fitMs", "validateMs" } }
```
Each petal is a closed, outward-oriented manifold solid (inner face, outer face, rounded rim, closed attachment end). The base is a separate closed solid; contact with the base at the strip is by design and excluded by id, stated in the report.
Refinement: `parent` maps for a doubled-resolution mesh: every coarse grid vertex is a grid vertex of the fine mesh (`refinement: {parentHash, coarseToFine:[...]}`).

A blocked result still returns the attempted mesh flagged by status. The caller keeps the last valid one.

## Snapshot (JSON)
Same shape, `format:"flower-bud-snapshot"`, `version:1`, `units:"mm"`, `handedness:"right"`, `up:"z"`, the full request, and typed arrays as `{ "type":"Float64Array", "data":[...] }`, `Uint32Array` indices. Round-trips bit for bit.

## Exact terms used in every report
- *sampled observation*: true at the poses tested. *Guarantee*: only for things true by construction (say which).
- `ok` = no crossings found by the exact triangle test and constraints met; `infeasible` = the request does not fit; `numerical-failure` = NaN, non-convergence; `unverified` = check skipped.
- Contact and coverage are always separate.
