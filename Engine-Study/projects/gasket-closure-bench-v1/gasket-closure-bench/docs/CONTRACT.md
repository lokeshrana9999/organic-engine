# Data and module contract (v1)

This file is the only coupling between the generator, the inspector, the fixtures and the studio.
Software test targets only. No pressure, fluid-tightness, safety, manufacturing or hardware claims.

## Conventions

- Right-handed coordinates. Lengths in design units (`du`), angles in degrees at the API, `t` parameters unitless.
- Reference half-width `D = 0.5 du`. Measurement uncertainty is `tolerance = 1e-5 * D`. Both scale with the model.
- Seam axis: `x` (arc-length `s` in [-D, D] on the reference fixture). Closing axis: `y` (side A is y >= 0, side B is y <= 0). Through-cover axis: `z` (`t`), inside is -z, outside is +z.
- The 20 degree fixture bends the seam in the xz plane about an axis parallel to y: `phi = s/Rc`, `Rc = 2D / (20deg in rad)`, `x = (Rc+z) sin(phi)`, `z' = (Rc+z) cos(phi) - Rc`. y is untouched, so the mating plane y = 0 stays exact.
- Triangles are counter-clockwise seen from outside the material (normals point out of the solid).
- Plain ES modules, Node >= 22, no runtime npm dependencies, no DOM in `src/`. Three.js is vendored and only used in `app/`.

## Snapshot (`gasket-closure-snapshot`, version `1.0.0`)

```js
{
  schema: 'gasket-closure-snapshot', version: '1.0.0', name: 'string',
  units: { length: 'du', angle: 'deg' }, handedness: 'right', referenceHalfWidth: 0.5,
  arrays: {                                  // JSON: { type, itemSize, data: [ordinary numbers] }
    positions:     { type: 'Float64Array', itemSize: 3, data },   // per vertex
    indices:       { type: 'Uint32Array',  itemSize: 3, data },   // per triangle
    materialIds:   { type: 'Uint32Array',  itemSize: 1, data },   // per triangle
    restCoordinates:   { type: 'Float64Array', itemSize: 3, data },  // optional, per vertex, undeformed xyz
    anchorIds:         { type: 'Uint32Array',  itemSize: 1, data },  // optional, per vertex, persistent IDs
    triangleIds:       { type: 'Uint32Array',  itemSize: 1, data },  // optional, per triangle, persistent IDs
    refinementParents: { type: 'Int32Array',   itemSize: 1, data },  // optional, per triangle: triangleId of the parent, -1 for none
  },
  materials: [ { id: 1, name: 'A.band', side: 'A', role: 'band' }, ... ],
  loops:     [ { id: 'rim-inside', role: 'inside'|'outside'|'side'|'boundary', closed: bool, vertices: [..] }, ... ], // oriented: material on the left seen from outside
  allowedPairs:   [ { a: 1, b: 11, hinge: false }, ... ],   // material ids intended to touch
  forbiddenPairs: [ { a: 2, b: 12 }, ... ],                 // documentation of explicit prohibitions; anything not allowed is forbidden
  seal: {
    surfaceA: [materialIds], surfaceB: [materialIds],   // the two facing seal surfaces: band + protected border within the span
    contactA: [materialIds], contactB: [materialIds],   // the band(s) where closure must be achieved
    inside:  { materials: [ids], loops: [loopIds] },    // an edge of a seal surface next to one of these is an inside edge
    outside: { materials: [ids], loops: [loopIds] },    // any other edge of a seal surface is a sealed side boundary
    stations: [ { p: [x,y,z], across: [x,y,z], normal: [x,y,z] }, ... ], // >= 2, ordered along the seam. `across` = unit inside->outside, `normal` = unit closing axis from B towards A
  },
  topology: { id: 'string', rebind: null | { from, to, vertexMap: {type,itemSize,data}, note } },
  provenance: { generator, request, fixture, achieved }   // THE INSPECTOR MUST NEVER READ THIS
}
```

Material roles: `band`, `border` (protected border), `join` (fused end zones), `inside`, `outside`, `back`, `post`, `body`, `debris`.

`src/core/snapshot.js` exports:
- `createSnapshot(parts)`: accepts typed arrays, returns the in-memory form (`arrays.*.data` are typed arrays).
- `serializeSnapshot(snapshot) -> plain JSON object` (typed arrays become ordinary arrays, type declared).
- `loadSnapshot(objectOrJsonString) -> in-memory snapshot`. Validates schema, version, declared types, lengths, index range, finiteness. Throws `SnapshotError` with `.code`, never repairs input.
- `transformSnapshot(snapshot, { scale, rotate:[axis,deg], translate })`, `reverseEnumeration(snapshot)` (reverses triangle order, keeps winding and per-triangle data aligned).
- `defaultPolicy(snapshot, overrides)`: builds the policy below from the declarations.

Stations: `s` of a point is found between two consecutive station planes. Station plane i passes through `p_i` and is spanned by `across_i` and `normal_i`, with unit tangent `m_i` pointing along the seam. With `d_i = dot(x-p_i, m_i)`, `s = s_i + (s_{i+1}-s_i) * d_i / (d_i - d_{i+1})`. `s_i` is cumulative length of the station polyline from 0. `t = dot(x - p(s), across(s))`. Station planes coincide with the fixture's end planes, so span ends are exact to roundoff.

## Policy

```js
{ mode: 'exact' | 'measured', D, tolerance /* 1e-5*D */, normalDotMax: -0.95,
  allowedPairs, seal, path: { maxDepth: 6 }, maxSeparatedEvents: 2000 }
```

`exact`: input coordinates are taken as exact Float64 numbers. Contact needs exactly coincident geometry (predicate sign 0). A certified positive gap is `separated` however small. If it is below `tolerance` it is also recorded as an event with code `sub-tolerance-gap`.
`measured`: coordinates carry `tolerance` uncertainty. A gap below tolerance is `unresolved`, never contact.
Representational floor: `floor = 64 * 2^-52 * max |coordinate extent|`. Non-coincident geometry closer than, or crossing by less than, the floor is `unresolved` (`below-floor`). It never counts as contact.

## Inspector report (`gasket-closure-report`, version `1.0.0`)

`inspect(snapshot, policy = defaultPolicy(snapshot))` in `src/inspect/index.js` is synchronous, pure and never mutates input.

```js
{
  schema: 'gasket-closure-report', version: '1.0.0', mode, D, tolerance, floor,
  verdict: 'closed' | 'open' | 'fault' | 'unresolved' | 'invalid-input',
  reasons: [ { code, message, count } ],        // ordered, most important first
  counts: { broadPairs, narrowPairs, separated, allowedContact, crossing, invalidCoincidence, unresolved },
  events: [ { id, class: 'allowed-contact'|'crossing'|'invalid-coincidence'|'unresolved'|'separated', code,
              triangles: [i, j], materials: [ma, mb], points: [[x,y,z], ...], area, normalDot, gap,
              s: [s0, s1] | null, t: [t0, t1] | null, adjacency: 'none'|'vertex'|'edge'|'face' } ],
  topology: { vertices, triangles, components, componentOfTriangle?, boundaryEdges, nonManifoldEdges, inconsistentEdges, degenerateTriangles, duplicateTriangles },
  coverage: { length, coveredLength, fraction, intervals: [[s0,s1]], 
              interruptions: [ { s0, s1, length, class: 'open'|'unresolved', nearEnd: 'start'|'end'|null } ],
              largestInterruption, firstFailingStation, endpoints: { start, end },
              middleHalf: { covered, area, minWidth }, totalArea, worstNormalDot },
  path: { status: 'sealed'|'leak'|'unresolved'|'not-run', depth, route: [[x,y,z], ...], s: [s0,s1], minClearance,
          unresolvedCells, history: [ { depth, open, blocked, mixed, status } ], sides: { A, B } },
  map: { length, tRange: [t0,t1], contacts: [ { poly: [[s,t],...], a, b } ],
         cells: [ { tri, side: 'A'|'B', st: [[s,t],[s,t],[s,t]], class: 'allowed-contact'|'separated'|'crossing'|'invalid-coincidence'|'unresolved', coveredFraction, clearance } ] },
  numerical: { failures: [ { code, message, triangles } ], exactFallbacks },
  timing: { totalMs, ... }
}
```

Codes. invalid-coincidence: `duplicate-same-orientation`, `forbidden-pair`, `adjacent-inversion`, `welded`, `normal-not-opposing`. crossing: `transversal`, `coplanar-side-flip` or others as needed. unresolved: `below-floor`, `sub-tolerance` (measured mode), `numerical-failure`, `thin-channel`.
separated: `sub-tolerance-gap`, and `point-touch` / `edge-touch` are `allowed-contact` with `area: 0` on allowed pairs, `invalid-coincidence`/`forbidden-pair` otherwise.

Verdict precedence: `invalid-input` > `fault` (any certified crossing or invalid coincidence) > `open` (certified leak, or certified coverage failure) > `unresolved` > `closed`.
`closed` requires all of: zero faults, zero unresolved, positive-area allowed contact covering the whole span, both endpoints, every station of the middle half, `worstNormalDot <= normalDotMax`, and `path.status === 'sealed'` from both sides. Anything the inspector cannot certify is never `closed`.

Fields added during implementation: `coverage.largestInterruption` and all `length` fields are lengths in du. `path.bandS` is the s-range where the leak route crosses the contact band (only the stretch inside the interruption; use it to locate the leak, `path.s` spans the whole route). `path.routeSide`, `path.endRoundingRims`, `coverage.joinedRoundingGaps`, `counts.neighbourPairs`, `counts.impliedTouches` and `counts.subToleranceGaps` expose bookkeeping. `map.contacts[].a/.b` are triangle indices.
Additional codes. crossing: `passed-through`, `enclosed`. contact: `hinge-contact`. unresolved: `uncertified-touch`, `degenerate-triangle`, `undeclared-boundary`, `boundary-not-found`, `inconsistent-winding`, `coverage-uncertain`, `enclosure-not-checked`. note on a closed result: `open-mesh` (the mesh has open rims away from the seal). invalid policies: `bad-policy`. open: `leak-route`, `no-contact`, `coverage-interruption`, `start-not-covered`, `end-not-covered`.
`measured` mode can never return `closed`, because exact coincidence is also below the tolerance. `forbiddenPairs` beats `allowedPairs`. Closed-ring seams (first and last station coincide) are not supported.

### Pair rules
- Topological neighbours (shared vertex indices) are not contacts. They are still tested for inversion: overlap with positive area beyond the shared simplex is `adjacent-inversion`, unless the region pair is allowed with `hinge: true` (a fused crease folding shut), which is `allowed-contact` that does not count towards coverage unless both materials are in contactA/contactB.
- Coincident positions with different vertex indices are contact candidates. Shared indices across an A/B pair inside the span are `welded`, which is a fault, never contact.
- Contact between opposing faces of one component (folded strip) is judged by region pair like any other.

### Path test
Runs on the seal surface itself, triangle by triangle, in barycentric coordinates (no global chart, so outside meshes work). Cells are `blocked` (certified fully covered by positive-area allowed contact), `open` (certified free of contact) or `mixed`. Mixed cells are refined to `path.maxDepth`. A triangle with an uncertain pair can never become `blocked`, but its cells that are certainly clear of every nearby surface become `open` (to depth 5, within a work budget). If open cells alone connect an inside edge to an outside edge: `leak`, with a route. If inside and outside stay disconnected even when all mixed cells count as open: `sealed`. Otherwise `unresolved` (`thin-channel`). Cells connect only through shared edges of positive length. A connection through a single point is never certified either way, it makes the result `unresolved`. Side boundaries are sealed.

## Interval inspection (`src/inspect/interval.js`)

`inspectInterval(snapshot0, snapshot1, policy, motion)` and `inspectTrajectory([{ t, snapshot }], policy, motion)`; identical connectivity is required.
`motion = { type: 'linear' }` states that every vertex moves on a straight line at constant rate. `motion = { type: 'bounded', deviation: d }` states each vertex stays within `d` of that line. Any other or missing motion makes the interval `unresolved` with code `motion-not-declared`.

```js
{ schema: 'gasket-closure-interval', version: '1.0.0', motion, verdict: 'clear'|'allowed-contact'|'fault'|'unresolved',
  segments: [ { t0, t1, state: 'clear'|'allowed-contact'|'crossing'|'invalid-coincidence'|'unresolved', code, pairs, witnesses: [..] } ],  // tile [t_first, t_last] without holes
  events: [ { type: 'onset'|'release', bracket: [lo, hi], kind: 'vertex-face'|'edge-edge', triangles: [i,j], vertices: [...], state } ],
  stats: {...}, reasons: [...] }
```
Extra fields: `mode`, `segments[].codes` (pair count per code), `events[].code`, `stats.eventsOmitted` (events are capped at `policy.maxIntervalEvents`, 2000 by default, faults first, then evenly over distinct moments) and `error` for unusable input (connectivity mismatch, bad frames).
Additional interval codes. crossing: `pass-through`, `edge-interleaved`, `enclosed`. contact: `contact`, `line-or-point-contact`, `edge-or-point-touch`, `possible-graze`, `possible-edge-touch`. unresolved: `deviation-band`, `possible-contact`, `uncertified-contact`, `not-certified`, `orientation-ambiguous`, `edge-order`, `degenerate-triangle`, `subdivision-budget`, `enclosure-not-checked`, `bad-policy`, `index-range`.
`verdict` is the worst segment (fault > unresolved > allowed-contact > clear). Onset and release brackets are their own `unresolved`-free events; a segment boundary is placed inside the bracket.

## Generator (`src/build/index.js`)

`build(request, fixture) -> { ok, status: 'ok'|'infeasible'|'numerical-failure', code, message, snapshot, requested, achieved }`

```js
request = { approach: 0.7,  // 0..1. nominal front separation g = lerp(openGap, -maxCompression, approach)
            skewDeg: 0, taper: 0, crown: 0, offset: 0,        // du except skewDeg
            segmentsA: 48, segmentsB: 48, bandSegments: 8, sampling: 1 }  // sampling 2 doubles linear sampling everywhere
fixture = { kind: 'flat' | 'curved20', scale: 1 }
```
- One watertight solid: a frame around a slit. Front A (y >= 0) and front B (y <= 0) meet in a fused crease beyond each span end (`join` zones, |s| in [D, D+join]), then solid posts. The compliant rounded fronts are truncated at the shared mating plane y = 0, so contact positions are common and exact while A and B keep their own vertices and material IDs.
- `skewDeg` yaws the two crest lines against each other within the mating plane (lateral shift linear in s). `taper` is a linear change of gap along s, `crown` a quadratic one, `offset` a constant lateral shift. All are split symmetrically between A and B.
- Out-of-range or impossible requests return `infeasible` with the violated limit. Values are never clamped.
- `requested` echoes the request with units. `achieved` is measured from the finished vertex positions, with units.

## Fixtures (`src/fixtures/index.js`)

`fixtures: [ { id, title, description, category, expected: { verdict, codes?, coverage?, path?, notes }, make: () => snapshot, policy?: overrides, interval?: {...} } ]`. Expected outcomes are written before running the detector and are never edited to match it. A wrong expectation is recorded in RESULTS.md with the reason.
