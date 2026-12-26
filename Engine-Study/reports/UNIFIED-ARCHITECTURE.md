# Unified architecture

A recommended design for customizable, deformable organic 3D shapes, based on the experiments. Nothing here has been built. Evidence labels are defined in IMPLEMENTATION-AUDIT.md.

## Recommendation in short

**Keep several small solvers and give them one shared language.** Each part of a design is a *carrier* (a shape with addresses). Parts are joined, posed and brought into contact. Fine detail is added last, by address, but its height is announced to the contact solver first. One independent inspector judges the finished scene.

Do not build one big solver, and do not use one mesh as the common base. The evidence points against both.

## Order of evaluation

| Step | What happens | Taken from | Why here |
|---|---|---|---|
| 1. Carrier | Build stems, leaves, petals, bulk bodies | Duct, leaf, bud, soft | Own unknowns, own exact quantities |
| 2. Height budget | Each detail layer states its largest height per region | Botanical | Contact needs it. Added later it gave 12,087 crossings |
| 3. Join | Match loops, fillet, blend | Socket | Needs clean rings. An adaptive mesh was falsely refused |
| 4. Pose and flex | Bend, open, flex, press | Leaf, bud, socket, soft | Moves the surfaces that contact depends on |
| 5. Contact | Solve gaps with thickness, clearance and height budget | Bud, leaf | After flex: a leaf near a joint crossed 346 times when the tube moved |
| 6. Detail | Refine by address and apply relief along the deformed normal | Botanical, clay | Amplitude held to 2e-15 mm |
| 7. Inspect | Whole scene: crossings, folds, resting contact | Gasket, botanical | Solvers do not see each other |
| 8. Motion | Certify intervals between solved poses | Gasket | 10 s for a full flower |

Pressed bulk solids are the one exception: relief goes on before the press, because flattening is the effect wanted. Reversing 5 and 6 is the error to guard against.

## Core interfaces

Sketch only. Names are suggestions.

```ts
type Status = 'ok' | 'infeasible' | 'numerical-failure' | 'unverified' | 'invalid-input';

interface Address { part: string; chart: string; u: number; v: number; side?: 'front' | 'back' }

interface Carrier {
  charts: { id: string; periodic: [boolean, boolean]; restSize(u: number, v: number): [number, number] }[];
  evaluate(a: Address): { point: Vec3; normal: Vec3; du: Vec3; dv: Vec3; curvature: [number, number] };
  held(a: Address): number;            // 1 = may not move, falls smoothly to 0
  kind: 'sheet' | 'shell' | 'tube' | 'bulk';
}

interface DetailLayer {
  height(a: Address): { h: number; slope: [number, number] };
  bound(region: Region): number;       // largest |h|, read by the contact solver
  wavelength: number;                  // drives refinement
}

interface Obstacle {                   // what a contact solver may ask of any neighbour
  clearance(p: Vec3): number;
  foot(p: Vec3): { point: Vec3; normal: Vec3; curvature: [number, number] };
  facetError: number;                  // margin needed so two meshes do not interleave
}

interface Pose { solve(c: Carrier, neighbours: Obstacle[], budget: DetailLayer[]): Result }

interface Result {
  status: Status;
  requested: Values; achieved: Values;
  issues: { code: string; message: string; witnesses: Id[]; limit?: number; observed?: number }[];
  mesh?: Mesh; stale: boolean;         // true when the last valid shape is shown instead
}

interface Mesh {
  positions: Float64Array; triangles: Uint32Array;
  pointId: Float64Array;               // identity
  substance: Uint32Array;              // material, per triangle
  address: Float64Array; units: 'mm'; up: 'z'; handedness: 'right';
}
```

## Why each choice

| Choice | Evidence | Rejected option |
|---|---|---|
| Exact `evaluate` per address, not a shared mesh | Botanical and clay both evaluate exactly; clay's import moved a duct by 3.3% of its radius | One subdivision surface for all parts |
| `periodic` on charts | 0.558 mm seam jump | Hiding seams with a fade, which leaves a bald stripe |
| `bound()` on layers | Relief budgeting removed every crossing | Applying detail last without telling anyone |
| `facetError` on obstacles | 0.02 mm margin removed all false crossings on round ducts | Exact touching meshes |
| `kind` on carriers | Hollow tube squeezed wrongly with status `ok` | Letting any deformer run on any body |
| `held()` as one operator | Five different ramps today; the socket one held exactly on a foreign mesh | A ramp per tool |
| `stale` on results | Gasket shows "Contact closed" for a refused request | Trusting each panel to remember |
| Separate `pointId` and `substance` | `materialIds` means two different things today | Keeping one overloaded field |
| Inspector outside all solvers | It caught clay's false `ok` | Self-certification |

## Which product leads where

| Role | Lead | Support |
|---|---|---|
| Addresses, layers, relief | Botanical | Clay stroke distance |
| Stems and tubes | Duct | |
| Leaves and strips | Leaf | |
| Whorls and overlaps | Bud | |
| Joints | Socket | Duct adapters |
| Cushions and fruit | Soft | |
| Inspection and motion | Gasket | Botanical fold test |
| Refinement | Clay `refineAdaptive` | |

## Tradeoffs accepted

- **Conservative budgets widen shapes.** 27% at 0.45 mm relief in the closed bud. A local budget may win much of this back [H].
- **Two passes on commit.** Solve, then inspect. The user sees "not yet checked" for a moment. Botanical, soft and bud already work this way.
- **More interfaces than a single engine.** In return each solver keeps its exact quantity: duct perimeter, leaf length, bud spine length, soft volume.
- **Certified motion covers what is drawn**, meaning straight interpolation between solved poses. The interface should say so.

## What would change this recommendation

- The leaf route solver cannot run on a general `Obstacle` at interactive speed. Then keep analytic branches and fit them locally, for round stems only.
- Local height budgets still widen overlaps by more than 10%. Then relief should be limited where parts overlap.
- Resting contact cannot be classified without false passes. Then require a real gap everywhere.

Each has a test in EXPERIMENT-ROADMAP.md.
