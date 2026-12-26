# Clay Workbench: design and module contract

The method and the interfaces, as designed before the build. `docs/BRIEF.md` is the brief behind it. Where the code ended up different:

- `geomTol` and `normalDeg` are targets: a miss is reported but does not change the status.
- The silhouette check uses the sampled deviation from the true surface when that is at most half the limit, and rasterises otherwise.
- A rejected display rolls back to `work`.
- Each unfolded cell is re-aimed at its source along the strip actually crossed, so reach holds on doubly curved clay.
- Error-driven refinement stops at 1/64 of a wavelength; what stays above tolerance is counted in `stats.unresolvedLeaves`.
- Points of a path closer together than `spacing` are merged and counted. Gentle bends are rounded wider than `cornerRadius`.
- Uniform displays stop at 2 million triangles and `eval` at 4 million.

## Ground rules
- Plain ES modules, Node >= 20, no build step for core/metrics, **no DOM, no Three.js, no dependencies** in `src/core` and `src/metrics`.
- Right-handed, +Y up, +Z toward the default viewer. Units are abstract "design units" (`du`). Float64 positions, Uint32 indices, CCW = front.
- Deterministic: same request + fixture gives byte-identical output, independent of edit history. No Math.random, no Date in results (timings go in a separate `timings` field excluded from hashes).
- Never silently clamp, weld, drop or substitute. Every shortfall appears as a check with requested/achieved/unit, or a status.
- Status vocabulary: `ok`, `infeasible` (well posed, cannot meet requested limits), `numerical-failure` (NaN, degenerate, walk failed), `unverified` (a needed check could not run), `invalid-input` (rejected import, with witnesses). Status object: `{status, code, message, stage, witnesses:[...]}`.
- A check: `{name, requested, achieved, unit, pass:true|false|null, guarantee:'exact'|'sampled', samples?, witness?}`.
- Comments explain why, not what. No safety or manufacturing claims anywhere.

## Method

**Rest surface S(u).** Coarse triangle control mesh (quads split consistently, `coarse.quadId` keeps the quad). S is the Loop limit
surface: standard interior rules, cubic B-spline boundary rule on borders, corner vertices (tagged) interpolated. Every mesh vertex anywhere has a dyadic
anchor: root face + integer barycentrics summing to `D = 8192`. S(anchor) is the exact Loop limit position of the level-l control vertex there
(evaluate the control net lazily/memoized, or densely for uniform levels, then apply the limit mask), and N(anchor) comes from limit tangent masks. So uniform and adaptive
meshes sample *the same surface* and a vertex at a given anchor has the same rest position at every resolution.
Anchors on coarse edges/vertices are canonicalised to the lowest incident root face; `anchorId` is a deterministic safe integer from the canonical anchor.
This is the persistent vertex identity across levels, rebinds, undo and reload.

**Clay.** P(u) = S(u) + N(u) * h(u) * mask(u). h = sum over strokes; within a stroke use min distance to its sources. Strokes live in rest coordinates.
`mask` is a C2 ramp of geodesic rest distance to protected loops (0 on the loop, 1 beyond `protectWidth`), so protected loops never move. Attenuation is reported as a check/note, never silent.

**Geodesic support.** Frozen support mesh = uniform level `supportLevel` (default 3) sampling of S. For each path segment (split at support-face crossings) do a best-first
unfolding of support faces across shared edges into the plane, each face placed once, cut off at reach. A query point p in a placed face: project S(p) onto the support
triangle's plane, map affinely into the layout, take planar point-segment distance. This is geodesic by construction: it goes around the fold bend, never jumps a gap or a border.
Euclidean distance must never decide support. Holes: distance behind a hole is only approximate; document it.
Reach is exactly `radius`: h is exactly 0 beyond, and vertices there keep bit-identical positions.
`tracePath(a,b)` between anchors uses the same layout (straight line in the unfolding). Unlocatable or cross-component => explicit failure, never a bridge.

**Profiles.** S5 = quintic smoothstep. `groove`: -strength*S5((r-d)/(r*falloff)); `ridge`: +same; `stamp` 'dimple': dabs of the groove profile centred at `spacing` along the path;
`stamp` 'ring': raised cos^2-like ring centred at d=0.62r, half-width 0.38r*falloff. falloff in (0,1]. Shortest wavelength lambda = 2*shoulder width (= 2*r*falloff for groove/ridge/dimple; 2*0.38*r*falloff for ring).
For groove/ridge `spacing` is the path resampling interval. Path corners are rounded to `cornerRadius` (default = radius), achieved value reported. A *turn* is a maximal same-sign heading run with |angle| >= 30 deg; its arc is angle*rho on the centreline.

**Adaptive refinement (newest-vertex bisection).** Leaves of binary trees rooted at coarse triangles, refinement edge of a root = longest edge with total-order tie-break. Each round: mark, close
(marked edge => also mark that triangle's refinement edge, iterate), bisect. Always conforming, no T-junctions. Face IDs are deterministic safe integers encoding (root, path); parent/ancestor derivable and also stored.
Always built from the roots with all strokes, so it is history independent. Phase 1, mandatory: feature sampling (edge length in the support of a stroke <= lambda/8, <= turnArc/6). Phase 2: priority by the combined
error indicator until the budget is used or tolerances are met. Indicators, exposed separately as a brush-independent API: normal variation, measured curvature/sagitta (true surface at midpoint vs chord),
projected silhouette deviation (px, for the held camera, near view-tangent faces), feature wavelength ratio. Also expose a brush-free version where the caller passes any `evaluate(anchor)->{p,n}` and `sizeField`.
Uniform reference = 1->4 splits at the same dyadic anchors, `uniformLevel` up to 7.

**Three meshes.** `eval`: uniform level `evalLevel` (default 5), connectivity frozen for the whole session, used for contact. `work`: adaptive at the density budget.
Displays `A` and `B`: independent, each `{mode:'work'} | {mode:'proxy', triangles} | {mode:'uniform', level}` plus `policy:'enforce'|'inspect'`.
A proxy is a coarsening of `work` (a conforming subset of its trees). Display checks against eval/work: contact class, branch order, silhouette <= budget px, feature sampling.
Failure under `enforce` => roll back to the last valid display (or `work`), `rolledBack:true` with the failed checks and witness IDs. Under `inspect` it is shown but `rejected:true`.

**Freeze.** Topology and IDs do not change during a drag: `preview` only returns positions/normals for existing indices. Commit creates a new binding with `bindingId`, `parentBinding`, and an id map (faces: same/refined/coarsened with ancestor; vertices: kept/new/removed by anchorId).

## Data

```js
ClayMesh = {
  positions: Float64Array(3V), rest: Float64Array(3V), restNormals: Float64Array(3V), normals: Float64Array(3V), // normals: angle-weighted from this mesh's own triangles, by index only
  height: Float64Array(V), anchorFace: Uint32Array(V), anchorBary: Uint32Array(3V), anchorId: Float64Array(V),
  indices: Uint32Array(3F), cornerBary: Uint32Array(9F), // each corner in the frame of faceRoot, used for picking and corner attributes
  faceId: Float64Array(F), faceParent: Float64Array(F), faceRoot: Uint32Array(F), faceDepth: Uint16Array(F),
  faceMaterial: Uint32Array(F), faceRegion: Uint32Array(F), faceComponent: Uint32Array(F),
  protectedEdges: Uint32Array(2E), boundaryLoops: [{id, component, protected, vertices:[...]}], // oriented, surface on the left
  cornerUV: Float64Array(6F) | null, faceError: Float64Array(F) // measured max deviation from the true surface at edge midpoints + centroid, du
}
Fixture (JSON) = { schema:'clay-fixture/1', name, units:'du', vertices:[[x,y,z]...], faces:[[a,b,c] or [a,b,c,d]...], faceId?:[], material:[], region:[],
  materials:{id:{name}}, regions:{id:{name}}, protectedLoops:[{id,name,vertices:[...],closed}], corners?:[v...], cornerUV?:[[[u,v]...]...],
  identifications?:[[a,b]...],     // declared seam pairs: the only thing that ever merges vertices
  contactPairs?:[{a:{component|region}, b:{component|region}, name}] }
Stroke = { id, kind:'groove'|'ridge'|'stamp', stamp?:'dimple'|'ring', points:[{face, bary:[u,v,w]}], radius, strength, falloff, spacing, cornerRadius? } // face = coarse triangle index (root), bary floats summing to 1
Request = { schema:'clay-request/1', id, units:'du', strokes:[], budget:{triangles:40000}, display:{A:{mode:'work',policy:'enforce'},B:{mode:'proxy',triangles:12000,policy:'enforce'}},
  evalLevel:5, supportLevel:3, protectWidth:0.06,
  requirements:{intervalsPerWavelength:8, intervalsPerTurn:6, silhouettePx:1, geomTol:1e-5, normalDeg:2},
  contact:{touchTol:0.002, nearTol:0.1}, camera:{type:'perspective'|'orthographic', position, target, up, fovY, orthoHeight?, width:1440, height:1000} }
```
Missing optional fields get documented defaults and appear in `result.request` (normalised). Bad fields => `invalid-input`, never coerced.

## Scene (`src/core/scenes.js`, `createDefaultScene()` returns a Fixture; fixture JSON is also written to `fixtures/`)
- Panel: 4 x 3 du, 8 x 6 quads, gently doubly curved relief (bow ~0.35 du plus a slow undulation), centre near (-0.95, 0, 0), all 4 borders protected, corners tagged, two material regions divided on a coarse edge line.
- Fold: hairpin strip at x in ~[1.45, 2.45], y in ~[0.15, 1.5]; flanks ~0.12 du apart in z, semicircular bend at the right side (coarse rows enough to make it round), front flank normal +Z, back flank -Z. Regions front/bend/back.
- Sheets: two disconnected gently curved sheets around x in ~[1.4, 2.6], y in [-1.5,-0.2], gap ~0.05 du in z, laterally offset so both are visible from the front.
- `createMinimalScene()`: one small panel (2x2 quads) plus a second sheet 0.05 behind it, for fast sweeps.
- Default camera: perspective three-quarter view framing everything at 1440 x 1000.

## API

`src/core/index.js`
```js
build(request, fixture, ctx?) -> Result            // documented entry point; ctx is optional cache only, must not affect output
Result = { status, code, message, stage, witnesses, request, meshes:{eval, work, A, B}, displays:{A:{requested, achieved:{mode,triangles,vertices}, checks, rejected, rolledBack, reason, minTriangles?}, B}, 
           checks:[...], strokes:[{id, lambda, maxEdge, turns, reach, affectedVertices, attenuated...}], contact:{...}, binding:{bindingId,parentBinding,map}, timings:{...ms by stage}, stats:{...} }
           // on infeasible the meshes that exist are still returned, flagged; the session decides what is shown
importFixture(json) -> {status, fixture?, topology:{components, eulers, boundaryLoops, valenceHistogram,...}, warnings, witnesses}
createSession(fixture, request, opts?) -> { result, lastValid, preview(strokes, which)->{positions, normals, height, changedCount}, commit(patchOrStrokes), undo(), redo(), reset(), setDisplay('A'|'B', spec), canUndo, canRedo, snapshot(), history }
exportSnapshot(result, fixture, {meshes:['work',...]}) -> JSON-able object, schema 'clay-snapshot/1'; typed arrays as {type:'Float64Array', itemSize, data:[...]}; includes request, fixture, mesh ids, parentage, content hash
loadSnapshot(obj) -> {status, request, fixture, meshes, hash}   // validates; tampered or wrong version => invalid-input
hashMesh(mesh) -> hex string
subdivideUniform(fixtureOrTopology, level), refineAdaptive({topology, evaluate, sizeField, indicators, budget,...}), // brush independent
estimateError(...), errorIndicators(...), transferAttributes(...), relateMeshes(oldMesh,newMesh) (parent map), // brush independent
createSurface(topology).evaluate(anchor), createSupport(surface, level), distanceField(...), tracePath(...), anchorFromHit(mesh, triangleIndex, [b0,b1,b2]) -> {face,bary}
createDefaultScene, createMinimalScene, defaultRequest(fixture), presets (exported object: groove, backside, budget40, budget120, transferStamp)
```

`src/metrics/index.js`. Pure functions over plain `{positions, indices}`; no knowledge of strokes or build.
```js
sectionMesh(mesh, {point, normal}) -> {polylines:[{closed, points:Float64Array, faces:Uint32Array}], segmentCount}
compareSections(secA, secB, {spacing}) -> {aToB:{p50,p95,max,witness}, bToA:{...}, p95, max, samples}
topologyReport({positions, indices, protectedEdges?}) -> {boundaryEdges, boundaryLoops, nonManifoldEdges, nonManifoldVertices, inconsistentOrientation, degenerateTriangles, duplicateTriangles, tJunctions, components, euler, witnesses, failures}
projectPoint(camera, p) -> [xPx, yPx, depth]; cameraBasis(camera); cameraRay(camera, xPx, yPx)
renderIds(mesh, camera, {labels, supersample}) -> {width,height,scale, id:Int32Array, depth:Float32Array}   // z-buffered software raster, both sides drawn
silhouetteDeviation(refMesh, testMesh, camera, {labelsRef, labelsTest, supersample=2, searchPx}) -> {maxPx, p95Px, changedPixels, witness:{x,y}, resolutionPx}
   // bidirectional distance between depth-tested component outlines. State the resolution; do not claim better.
createTriangleIndex(mesh, {filter?}) -> {closest(p)->{distance, point, triangle, signed}, raycast(o,d)->[{t,triangle,front}] sorted}
contactProbe(mesh, pairs, {touchTol, nearTol, probes}) -> {pairs:[{name, class:'penetrating'|'touching'|'near'|'apart', minGap, witness, probeCount, histogram}]}  // signed gap; sheets may be open
branchOrder(mesh, rays, labels) ; compareBranchOrder(refMesh, testMesh, camera, {labelsRef, labelsTest, grid:[48,32], jitterPx:1}) -> {changed, stable, unstable, witnesses}
   // a ray counts as changed only if the reference ordering is stable under jitter
```
Core imports metrics; metrics never imports core. Performance target: silhouette of two 40k meshes < 250 ms, contact probe on 200k-triangle eval < 200 ms, section of 200k < 60 ms.

Build time targets on 4 cores, no GPU: minimal scene < 60 ms warm ctx; default scene 40k < 1.2 s cold, 120k < 4 s; preview of one stroke on 40k < 16 ms p95.
