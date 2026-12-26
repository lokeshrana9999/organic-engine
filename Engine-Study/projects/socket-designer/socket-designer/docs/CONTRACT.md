# Socket Designer: core contract (v1)

Right-handed coordinates. Lengths are in the declared design unit (`mm`), angles in degrees.
The core (`src/core/index.js`) is a plain ES module: no DOM, no Three.js.

## Conventions

- The **aperture frame** `{origin,u,v,n}` belongs to the panel. `u × v = n`, and `n` points **downstream** (from the panel into the tube). In the shipped fixtures `n = (0,0,-1)`, so the tube hangs below the panel and z is up.
- Triangle orientation: normals point to the *front* of the lining, i.e. away from `n` on the panel and **into the lumen** on the adapter and tube.
- Joint loops (`aperture`, `mount`) are listed counter-clockwise about `n` (positive signed area in `(u,v)`). `seamId` marks the correspondence seam and need not be the first entry.
- "Lining" = the single-sheet surface. "Solid" = a separate, derived closed shell. They are reported separately.
- No strength, pressure, safety or manufacturing claims are made. Thresholds are software test targets.

## Part fixture (`socket-designer/part@1`)

Panel and tube are **separate JSON files**. A fixture is `{ panel, tube }`.

```js
{
  schema: "socket-designer/part@1", kind: "panel" | "tube", name, units: "mm", handedness: "right",
  types: { positions:"Float64", triangles:"Uint32", vertexIds:"Uint32", triangleMaterialIds:"Uint32", stations:"Float64" },
  positions: [x,y,z,...], triangles: [a,b,c,...],      // triangles index into positions
  vertexIds: [...],                                    // immutable, unique inside the part
  triangleMaterialIds: [...], materials: { "1":"panel", "2":"panel.dimple", "3":"panel.lid" }   // tube: "20":"tube"
  // panel only
  loops: { aperture:{ vertexIds, seamId }, perimeter:{ vertexIds } },     // perimeter is pinned
  frame: { origin, u, v, n },
  regions: { dimple: { materialId:2, centerId } , lid?: { materialId:3, removable:true } },
  installation: { type:"box", halfU, halfV, depth },   // convex keep-in volume, aperture frame, 0..depth along n
  // tube only
  loops: { mount:{ vertexIds, seamId }, outlet:{ vertexIds } },           // outlet is fixed in space
  stations: [...],                                     // per vertex, distance downstream from the mount ring; each ring shares one value; mount = 0
  envelope: { clearRadius },                           // lumen the tube needs kept open along the route
  incomingTangent: { axis:[x,y,z], maxAngleDeg }       // allowable mean direction (downstream) at the mount ring
}
```
Panel IDs and tube IDs live in disjoint ranges in shipped fixtures (panel from 1, tube from 100001). If they collide the core remaps tube IDs and publishes `parentage.idMap`.

## Request (`socket-designer/request@1`)

| field | unit | meaning (how it is measured) |
|---|---|---|
| `width` | mm | full lateral extent of the tube mount ring, along the ring's own lateral axis (u rotated by tilt) |
| `length` | mm | adapter length: distance along `n` from the aperture plane origin to the mount-ring centroid (vertex-loop, arc-length-weighted) |
| `sideBias` | mm | mount-ring centroid offset along `u` |
| `tiltDeg` | deg | signed tilt of the mount-ring plane in the u–n plane: `atan2(m·u, m·n)`, m = downstream ring normal |
| `adapterRadius` | mm | meridional fillet radius where the adapter leaves the panel |
| `blendLength` | mm | tube distance over which edits and panel displacement decay to zero |
| `response` | – | response-profile exponent p; weight at station s is `1 - S((s/blendLength)^p)`, `S(x)=x³(10-15x+6x²)` |
| `heldStation` | mm | declared downstream ring; every tube vertex with station ≥ this must not move. `blendLength ≤ heldStation` or the request is infeasible |
| `flex` | `{amplitude mm, rockDeg deg}` | panel displacement at the aperture: translation along `-n`, rotation about `v`. Zero on the pinned perimeter |
| `correspondence` | | `"auto" \| "arc" \| "monotone"` (**bind field**) |
| `sampling` | | `1 \| 2` linear sampling (**bind field**) |
| `wall` | | `{mode:"lining"\|"solid", thickness mm}` |
| `repair` | | `{winding:false, units:false, lid:false}` explicit opt-in repairs (**bind field**) |
| `validation` | | `"full" \| "fast"`; fast skips self-intersection and the solid, and can only return `unverified` |

`width,length,sideBias,tiltDeg` are absolute values in the aperture frame *moving with the flexed panel*. Omitted fields are filled from `defaultRequest(fixture)` and listed in `report.defaulted`. Nothing is ever clamped.

## API

```js
import { build, openSession, defaultRequest, parameterSpec, importPart, toSnapshot, loadSnapshot,
         sectionMesh, curvatureCombs, VERSION } from './src/core/index.js';

importPart(jsonObjectOrString) -> part            // parses/validates the schema, throws CoreError{code} if unreadable
defaultRequest({panel,tube}) -> request           // measured from the fixture's rest shape
parameterSpec({panel,tube}) -> [{key,label,unit,min,max,step,default,group}]   // UI ranges; they include infeasible values on purpose. nested keys use dots ("flex.amplitude")
build(request, fixture) -> Result                 // cold: validate, bind, generate, validate
openSession(fixture, request?) -> Session
  session.result                                  // last VALID (ok|unverified) Result, or null
  session.last                                    // last attempt, valid or not
  session.edit(patch) -> Result                   // connectivity frozen. Bind-field change => status "rejected", code "REBIND_REQUIRED"
  session.rebind(patch, reason) -> Result         // explicit; increments bindRevision
sectionMesh(mesh, {point,normal}) -> [{points:[[x,y,z]..], closed}]
curvatureCombs(result, {columns=8, scale=1}) -> [{points:[[x,y,z]..], tips:[[x,y,z]..], curvature:[1/mm..]}]
```

### Result

```js
{
  status: "ok" | "unverified" | "infeasible" | "numerical_failure" | "rejected",
  // rejected = the input itself is wrong (bad topology, units, winding, hidden lid); infeasible = valid input, no solution under the constraints
  reasons: [{ code, message, parameter?, expected?, observed?, unit?, witnessIds:[] }],   // empty when ok
  repairs: [{ code, message, ids:[] }],
  request, defaulted: [],
  mesh: null | { positions:Float64Array, restPositions:Float64Array, triangles:Uint32Array, vertexIds:Uint32Array, triangleMaterialIds:Uint32Array },
  solid: null | { positions, triangles, vertexIds, triangleMaterialIds, report:{ status, closed, volume, minThicknessObserved, inverted, reasons } },
  model: null | { frame /*flexed*/, restFrame, materials, loops, anchorIds, rings, transition, extraordinary, centerline, correspondence, parentage, bindRevision, connectivityKey, columns },
  diagnostics: null | {...},
  timings: { bindMs, generateMs, validateMs, totalMs }
}
```
`mesh` is null unless status is `ok`/`unverified`. The caller keeps the last valid result. When a candidate was built but failed, `candidate` holds the mesh for inspection (never presented as valid).

Session details
- `edit` and `rebind` patches merge onto the last *attempted* scalar request, so a refused value stays until you change it. Refused bind-field changes do not stick.
- A failed `rebind` keeps the previous binding and its revision. If the fixture itself was refused, nothing is bound and `edit` answers `REBIND_REQUIRED` until a `rebind` succeeds.
- Connectivity is chosen on the fixture's default shape, never on the request, so a cold build and a warm edit of the same request give the same mesh.
- Asking for a solid wall that cannot be built makes the whole request `infeasible` (reason parameter `wall.thickness`). The lining is never altered to make the wall fit.

Limits the core applies (software targets, exported as `THRESHOLDS`): triangle quality ≥ 0.08; joint angle ≤ 10° at sampling 1 and ≤ 5° at sampling 2; dimension drift ≤ 1 % (against at least 1 mm or 1°); a tube wall triangle may turn at most 40° from its rest direction (`TUBE_FOLDS`); no bend of the wall may be tighter than the declared adapter radius (`ADAPTER_TOO_SHORT`).

`JOIN_ANGLE` measures the angle between neighbouring triangles across the joint. "Tangent error" compares the direction the adapter uses with the one re-measured on the neighbouring sheet.

Codes: `SCHEMA, UNITS_MISMATCH, WINDING_FLIPPED, NONMANIFOLD_EDGE, INCONSISTENT_ORIENTATION, UNEXPECTED_BOUNDARY, HIDDEN_LID, MULTIPLE_LIDS, LOOP_INVALID, DUPLICATE_ID, REBIND_REQUIRED, ADAPTER_TOO_SHORT, RADIUS_DOES_NOT_FIT, BLEND_EXCEEDS_HELD, HELD_BEYOND_TUBE, TUBE_FOLDS, ENVELOPE_EXCEEDED, TANGENT_CONE, CLEARANCE, PASSAGE_BLOCKED, SELF_INTERSECTION, BAD_TRIANGLE, JOIN_ANGLE, NONFINITE, SOLVER, VALUE_RANGE, CHECKS_SKIPPED`.

`model` details
- `loops`: `{ perimeter, outlet, aperture, mount }` each `{ vertexIds, indices, role:"pinned"|"fixed"|"joint", boundary:bool }`, oriented CCW about n.
- `anchorIds`: `{ pinned:[ids], held:[ids] }`
- `rings`: adapter rings from aperture to mount `[{ indices:[...], count, zone:"fillet"|"wall"|"transition" }]` (sampling 1 rings; at sampling 2 indices still valid as base vertices)
- `extraordinary`: `[{ id, index, valence, ring, curvature }]`; `transition`: `{ counts:[47,53,58,64], maxCurvatureAt, tightestCurvature }`
- `centerline`: `[[x,y,z],...]` from upstream of the aperture to the outlet
- `correspondence`: `{ selected, pairs:[[t_aperture,t_tube]...], arc:{cost,...}, monotone:{cost,...}, monotonic:bool, reverse:{ monotonic, maxDisagreement } }`
- `parentage`: `{ idMap: null|[[partKind,sourceId,newId]...], generated:[[id, parentA, parentB]...] }` for refinement midpoints; adapter base vertices are listed in `parentage.adapter: [[id, ring, t]]`

`diagnostics`
- `values`: `[{ key,label,unit,requested,achieved,drift,ok }]` achieved is re-measured from output triangles, `drift` in percent for lengths or null
- `topology`: `{ vertices,triangles,edges,euler,components,boundaryLoops,boundaryLoopNames,interiorEdgesOk,maxFacesPerEdge,oneFanPerVertex,orientationConsistent,duplicateFaces,coincidentVertices }`
- `geometry`: `{ minQuality, minQualityTriangle, sharpestUnintendedTurnDeg, sharpestEdgeIds, joinAngleApertureDeg, joinAngleMountDeg, tangentErrorApertureDeg, tangentErrorMountDeg, signedArea:{aperture,mount}, heldDrift, pinnedDrift, dimple:{depth,restDepth,blind}, selfIntersections /*null if skipped*/ }`
- `probe`: `{ open, hits:[triangle...], minClearance, requiredClearance, stations:[{point,normal,area,closedLoops,encloses}] }`
- `envelope`: `{ ok, margin, worstId }`

Triangle quality = `4√3·area / Σ edge²` (1 is equilateral).

## Snapshot (`socket-designer/snapshot@1`)

`toSnapshot(result)` returns plain JSON: `{ schema, coreVersion, units, handedness, types, status, request, positions, restPositions, triangles, vertexIds, triangleMaterialIds, ...model fields, diagnostics, solid|null }` with ordinary arrays and `types` naming each typed array. `loadSnapshot(json)` checks the schema and restores `{ mesh, model, diagnostics, request, status, solid }` with typed arrays.

## Material IDs
1 panel, 2 panel.dimple, 3 panel.lid (never in output), 10 adapter.fillet, 11 adapter.wall, 12 adapter.transition, 20 tube.

## File layout and ownership
- `src/core/**`, `fixtures/generate.js`, `fixtures/{round,oblique}.{panel,tube}.json`, `tests/core*.test.js`: core author
- `verify/**`, `fixtures/generate-transfer.js`, `fixtures/generate-negative.js`, `fixtures/transfer.tube.json`, `fixtures/negative/*`, `examples/*`: verification author. `verify/measure.js` must not import from `src/`.
- `app/**`, `server.js`, `scripts/vendor-three.js`, `vendor/**`, `presets/*`, `verify/browser.js`: editor author
