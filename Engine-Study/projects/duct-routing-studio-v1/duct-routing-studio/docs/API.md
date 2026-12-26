# Core API

The core is plain ES modules with no dependencies and no DOM. Import from `core/index.js`.

```js
import { build, defaultRequest, defaultFixture } from './core/index.js';
const result = build(defaultRequest(), defaultFixture());
```

## Conventions

- Right-handed xyz. `T x N = B` in every section frame. Lengths are abstract design units (`du`), angles are degrees in requests and radians inside path frames.
- Normalized station `s` runs 0 (inlet) to 1 (outlet) by arc length. Material coordinate `m` runs 0 to 1 around the wall from the seam, in the direction N to B (crown, right, floor, left when looking downstream).
- Section coordinates are `[p, q]`: `p` along N (crown), `q` along B (right). World point = position + p N + q B.
- Flange tangents both point downstream: into the duct at the inlet and out of it at the outlet.

## build(request, fixture, options?)

`request` (`duct-request/1`). Omitted fields take the values of `defaultRequest()`. Unknown fields and out-of-domain values are refused (`DOMAIN` holds the limits); nothing is clamped.

| Field | Meaning |
|---|---|
| `route.handles` | two interior points the centreline passes through |
| `route.tangentLengths` | control-arm length at each flange |
| `route.lengthLock` | `{ enabled, target, direction }`. Both handles slide by one common amount along `direction` until the arc length matches. The solve stays on the side of the shortest route where the requested handles sit |
| `stations[5]` | `{ s, perimeter, aspect, roundness, offsets: [crown, right, floor, left] }` at fixed s = 0, .35, .60, .85, 1. Aspect is width / height. Roundness 1 gives fully round lateral turns |
| `hold` | `"perimeter"`: scale each section to its specified perimeter. `"area"`: hold the circle-equivalent area and let the perimeter grow. The perimeter goal then reports the miss |
| `twist.stationsDeg[5]` | twist added to the rotation-minimizing frame. Station 0 must be 0 |
| `outlet.mode` | `"open"` or `"cover"` |
| `outlet.cover` | `{ offset, lateral: [p, q], tiltDeg: [aboutN, aboutB], shoulderScale, closureHeight }` |
| `adapters.inlet / outlet` | `resample: null \| "arc-length"`, `order: null \| "reverse"`, `station: null \| "from-loop" \| "recut-loop"`; outlet also `phase: null \| "twist" \| "relabel"` |
| `requirements` | `{ clearance, minArea }`, goals that are judged but do not invalidate the geometry |
| `sampling` | `{ stations: 20\|40\|80\|160\|320, around: 32\|64\|128\|256 }` |

`fixture`: `{ flanges: { inlet, outlet }, obstacle }`. A flange is `{ origin, tangent, loop: [[x,y,z]...], mark }`: an ordered, planar, world-space loop, counterclockwise about its tangent. The native contract is 64 equally spaced samples; anything else needs an adapter. `obstacle` is `{ name, center, size, yawDeg }` or `null`. Unknown fixture fields are refused.

`options`: `{ previous, rebind }`. With `previous`, a request that would replace connectivity is refused unless `rebind` is true; `result.rebind` then maps old vertices to new ones by material ID.

### Result

| Field | Meaning |
|---|---|
| `status` | `ok`, `infeasible`, `numerical-failure`, `unverified`, `unsupported` |
| `issues[]` | `{ status, code, message, stage, locks, requested, achieved, unit, witness, suggest }` |
| `goals[]` | `{ name, verdict, requested, achieved, unit, witness }`; a valid duct can still miss a goal |
| `checks` | `frames, inversion, sections, fit, remote, cover, obstacle`; each `{ verdict: pass\|fail\|unverified\|not-applicable, value, unit, witness, method }` |
| `requested`, `achieved` | the normalized request, and measured values. `achieved.stations[k]` keeps `requested`, `smooth` and `tessellated` apart; `achieved.series` holds the station plot; `achieved.handles` shows where a length lock moved the handles |
| `mesh` | `positions` Float64Array xyz, `indices` Uint32Array, `triangleRegions`, `materialIds`, `rest`, `topology` (`boundaryLoops`, `declared`, `patches`), `frames`, `rings`. Present on validity failures too, so the witness can be drawn; `null` when nothing was constructed |
| `evaluator` | `path(s)`, `section(s)`, `point(s, m)`, `entrance(n)`, `seam(n)`, `length`. Smooth values, independent of the mesh. `s` outside 0..1 throws a `RangeError` |
| `anchors`, `rebind`, `refinement`, `relabel`, `adaptersApplied`, `timing` | bookkeeping |

Connectivity arrays are shared between results with equal sampling and outlet mode, so `a.mesh.indices === b.mesh.indices` across an edit.

## Other exports

- `refine(result, fixture)`: the same design at doubled sampling with `refinement.parents`, `weights`, `parentTriangle`.
- `toSnapshot(result, fixture, meta?)`, `loadSnapshot(json)`: versioned JSON (`duct-snapshot/1`). The loader validates, restores typed arrays and offers `rebuild()`.
- `explainLocks(request, fixture)`: releases one lock at a time and reports which release removes the conflict.
- `compareOptions(base, fixture, options)`: builds named variants side by side.
- `createSession(request, fixture)`: undo, redo, reset, presets and the last valid result, without a DOM.
- `compareConstructions(stationSpec, samples?)`: opposed splines against a radial construction, with the angles or wall positions where the radial one fails.
- `flangeFrom`, `circle`, `moveFlange`, `boxCorners`, `transportStep`: fixture and geometry helpers.
