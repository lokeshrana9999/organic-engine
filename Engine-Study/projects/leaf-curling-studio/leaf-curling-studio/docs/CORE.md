# Core API

`core/index.js` is an ES module with no DOM, renderer or package dependency.
Units: millimetres, degrees in requests, radians and 1/mm inside `spine`.
World axes are right-handed with +y up.

## build(request, fixture, options?)

Both arguments are partial; missing fields come from `DEFAULT_REQUEST` and
`DEFAULT_FIXTURE` (`core/schema.js`). `RANGES` lists every numeric field with
limits, unit and label, keyed by path such as `request.route.wrap`. A value out
of range is reported, never clamped. `options.selfCross: false` skips one check
and makes the best possible status `unverified`.

```
request = {
  mode: 'follow' | 'free',
  base:     { position:[x,y,z], yaw, pitch, roll, lockDirection },
  controls: { rootBend, middleBend, tipBend, roll, curlLeft, curlRight, cup, looseTip },
  route:    { face: 'back' | 'front', wrap, minExit, approachWindow },
  response: { margins: 'lift' | 'rigid', maxLift, strain: 'relax' | 'hold' },
  limits:   { maxStretch, minBendRadius, penetration, contactGap },
  sampling: { stations, across, refine: 1 | 2 },
  basePose: null | carried pose from toFree()
}
fixture = {
  blade:  { profile: 'leaf' | 'strip', length, maxWidth, rootWidth, tipWidth, widestAt, thickness, pinned },
  branch: { center, yaw, tilt, roll, length, radius, oval, ovalAngle, taper, bend }
}
```

Positive bends, curls and cup turn toward the **front** face. The default leaf
runs along +x with its front up; the default branch axis is world z.
`route.face` is the wrap direction: `back` rolls over the top of the branch with
the back face touching, `front` rolls under it with the front face touching.
The **left** edge is the left hand of someone at the root looking to the tip
with the front face up (that is -z in the default pose).

`wrap` is how far the branch's outward normal turns about the branch axis
between first and last contact. On a circular branch it is the usual wrap angle.

## Result

| Field | Content |
| --- | --- |
| `status` | `ok`, `infeasible`, `numerical-failure`, `unverified`. Only `ok` is a valid pose. |
| `issues[]` | `{ code, message, witness }`. Codes: `out-of-range`, `length-shortage`, `route-leaves-branch`, `root-inside-branch`, `no-tangent-route`, `approach-too-short`, `approach-not-converged`, `unsupported-bend`, `bend-too-tight`, `branch-clip`, `margin-clip`, `margin-blocked`, `self-crossing`, `mesh-too-coarse`, `check-incomplete`. |
| `mesh` | Present for any shape that could be constructed, including rejected ones. `positions` (Float64 xyz), `indices` (Uint32), `rest` (s, w, t per vertex), `materialIds` (Uint32), `triangleRegions` with `regionNames`, `boundaryLoops`, `anchors`, `parents` (refined meshes), `topology`, `midSurface`, `stations`, `across`, `row`, `sheet`. |
| `spine` | `segments` `[s0, s1, bend, twist]`, `frames[i]` `{P,T,B,N}` per station, `zones[i]` (`pinned`, `approach`, `contact`, `exit`, `loose`, `free`), `regions` (slider influence in mm). |
| `margins` | Per station: `liftLeft/Right` (extra crosswise curvature, 1/mm) and `openLeft/Right` (share of cup and curl kept). |
| `route` | Follow mode. `contactStart/End` (mm along the leaf), `startPoint`, `endPoint`, `exitDirection`, `requestedWrap`, `achievedWrap`, `intended[]` `{s, p}` which runs past the blade end when it is too short, `solver`, `surfaceDrift`. |
| `budget` | Follow mode. `pinned + approach + contact + exit + looseTip`, `required`, `available`, `shortage`, `spare`, `largestWrapThatFits`. |
| `contact` | `route` (tangent point to tangent point) and `withinGap` (`spine`, `left`, `right` intervals closer than `limits.contactGap`). The gap intervals run slightly past the tangent points by geometry. |
| `clearance` | `minSampled` (vertices, plus edge midpoints and centroids where faces touch), `guaranteedLowerBound`, `clips[]`, `perVertex` (NaN = proven out of reach). |
| `stretch` | Mid-surface principal stretch `max`, `min`, where, and `field[stations*across]`. Evaluated on the continuous strip at every spine segment, so it does not depend on mesh density. |
| `selfCross` | `hits[]` `{ s1, s2, point, ids }`. |
| `table` | Requested and achieved value for every control, with unit and note. |
| `tip`, `timings` | Free tip position and direction; ms for generation and validation. |

Mesh layout: front sheet then back sheet. `vertex = sheet*face + row*i + j`,
`i` = station from root to tip, `j` = 0 at the right edge to `across` at the left.

## Other exports

- `createSession(request, fixture)`: `edit(patch, dragKey)`, `endDrag`, `undo`, `redo`, `reset`, `replace`, `toFree`, `toFollow`, `current`, `valid` (last valid pose), `canUndo`, `canRedo`.
- `toFree(result)`: free-mode request that reproduces the achieved shape exactly.
- `blendPose(a, b, t)`: length-exact pose between two results, for transitions.
- `wrapFromGuide(request, fixture, point)`: wrap angle whose exit points at a guide.
- `mirrorSetup(request, fixture)` (across z = 0), `reverseRoute(request)`.
- `checkTransition(from, to)`: detects passing through the branch between two poses; `clear`, `conflict` or `unresolved`, with intervals.
- `saveSnapshot`, `loadSnapshot`, `exportSequence`, `loadSequence`, `replaySequence`, `exportOBJ`, `digest`, `rebind(from, to)`.
- `sectionMesh(positions, indices, {normal, offset})`: cut segments and triangle ids.
- `createBranch(desc)`: `clearance(p)`, `foot(p)`, `mesh(nu, nphi)`, `frameAt(u)`, `surfacePoint(u, phi)`.

## Model

The spine is a chain of short constant-rate arcs, so its length cannot change.
The approach is solved for bend, twist and contact position; contact follows a
geodesic of the offset branch surface; the exit is free. Cross sections stay
perpendicular to the spine and keep their width along the arc. Cup, curl and
twist therefore cost surface stretch, which is measured on the finished shape
and compared with `limits.maxStretch`. This is geometry, not plant mechanics.
