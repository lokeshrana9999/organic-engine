# Core API, short usage

```js
import * as core from './src/core/index.js';
const prepared = core.prepare(core.defaultRequest());          // validates, freezes ids and connectivity
const r = core.solve(prepared, { opening: 0.4, petals: { R2P3: { lengthScale: 1.2 } } });  // merged over the prepared request
const s = core.solve(prepared, { request: fullRequest, opening: 0.4 });  // replaces the request (use this in the UI: removed overrides vanish)
const fast = core.solve(prepared, { request: fullRequest }, { validate: false });  // skips the exact check, status 'unverified'
```
`build(request, fixture)` = prepare + solve. Status: `ok | infeasible | numerical-failure | unverified | invalid`.
`r.messages[] = {level:'error'|'warning'|'info', code, text, ids, at:{s,point}, expected, observed}`.
`r.mesh.{positions,restPositions,indices,triangleMaterial,connectivityHash}`; indices and descriptors are shared between results, positions are new every time.
A malformed request, an unknown field or an out-of-range value gives `status:'invalid'` with `messages[].path` and `mesh:null`. `PROFILE_UNREACHABLE` (infeasible) also has no mesh. Keep the last valid result.

Other calls: `scanMotion(prepared,{from,to,samples,maxStep,onProgress,change,gaps})`, `checkCrossings(r,{pairs,limit})`, `minimumGap(r)`, `pairReport(r,a,b,{axis})`, `coverage(r,{targetRadius,samples})`, `orderReport(request|prepared)`, `measure(r,{gaps})`, `rebind(prepared,newRequest)`, `refine(prepared)`, `toSnapshot(r)`, `loadSnapshot(json)`, `schema`, `validateRequest`, `mergeRequest`, `ringProgress(schedule, opening)`.

## Message codes
| Code | Status | Meaning |
|---|---|---|
| `TIP_TRAPPED`, `NO_ROOM` | infeasible | A petal would have to be displaced further than `fit.maxOffset`. `ids`: the petal that asks, the one that would move, the one on its other side. `needed` and `budget` in mm; `observed` is the gap left if displacement stopped at the budget (negative: overlap). |
| `BASE_CROWDED` | infeasible | Petals cross next to their fixed strips, where nothing may move. |
| `CROSSING` | infeasible | Triangles cross; explained by another error, or the fit is off. |
| `ORDER_CYCLE`, `ORDER_CONTRADICTION`, `ORDER_SWITCH_IN_CONTACT`, `NESTING_REVERSED` | infeasible | The requested order cannot be layered; `at` names the shared area. |
| `PROFILE_UNREACHABLE` | infeasible, no mesh | Belly or tip radius cannot be reached with this length. |
| `FIT_UNRESOLVED`, `FIT_NOT_CONVERGED`, `NOT_FINITE` | numerical-failure | The solver gave up. Not a proof that the request cannot fit. |
| `REBUILD_REQUIRED` | invalid | Counts or resolution changed: call `rebind`. |
| `SHAPE_LIMITED` | info | Size is held, but the full tip curl does not fit at this opening. |
| `CLEARANCE_SHORT` | warning | Only with `gaps:true`: nothing crosses, but the smallest gap is below 75% of the clearance. |
| `CHECK_SKIPPED` | warning | `validate:false`. |

## Deviations from the contract
- Default `resolution` is `{along:28, across:12, rim:4, strip:2}` (43,296 triangles). `across` and `rim` must be even; `strip` (cells along the fixed strip) is new. `refineRequest` doubles all four.
- `closed.tipRadius` is a goal: the profile stops where the wound margins touch the axis, so small values mean "as tight as possible". Range 0.2..20 mm.
- `apexLean` shifts the neck of the closed bud sideways by `amount` mm toward `direction`; below the neck the axis stays straight.
- `overlapDirection` also accepts `0`: no overlap order, petals may only meet edge to edge.
- `closed = {bellyRadius, bellyPosition, tipRadius, cup, edgeRoll}`, `open = {angle, recurve, recurveStart, cup, edgeRoll}`. Ranges, units, labels and help texts for every field are in `schema`.
- Petal overrides: `cup` ±35, `edgeRoll` ±45, `tipCurl` ±60 degrees. New `hold` (0..1): at 0 these shapes give way inside the closed bud, at 1 they stay and the neighbours must make room.
- Signs: `cup` + turns margins toward the axis, `edgeRoll` + rolls margins outward, `tipCurl` + curls toward the axis, `sideBias` + widens the counter-clockwise side.
- `fit.maxOffset` (default 5 mm) limits the displacement neighbours impose on a petal; `fit.iterations` is the pass limit per ring (default 12).
- `validate:true` also repairs: where the exact check finds a crossing, more room is planted there and the pose is solved again, up to four times (`r.fit.repairs`). A `validate:false` preview can therefore differ from the validated pose. `r.timings = {generateMs, fitMs, validateMs, totalMs}`; `totalMs` includes repairs.
- `achieved.petals[id]` holds `spineLength, width, tipCurl, marginAngle, neighbourPush` (mm, deg) read from the solved grid. Thickness, area, volume and drift come from `measure`, which reads triangles; `thicknessMin` is the smallest distance between the two faces and is below the request at sharp folds.
- Material ids: 1 inner face, 2 outer face, 3 margin, 4 tip, 5 attachment, 6 base. Tip and attachment cover both faces and the rim there.
- `solve(..., {gaps:true})` adds `result.minGap {distance,a,b,point,pointB}`; slower, so off by default.
- Vertex layout of a petal block: inner grid (rows x columns, row 0 at the base, columns run counter-clockwise), outer grid in the same order, then the rim arcs. `petal.regions.grid` has the sizes.
