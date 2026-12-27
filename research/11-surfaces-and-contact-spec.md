> Kept as the full plan. The owner wants a lean version built first; the rest is on hold until the owner has been asked and agrees. The text below the line is unchanged. [12-surfaces-and-contact-build.md](12-surfaces-and-contact-build.md) says what is built, and decides where this text is out of date. The work is in GitHub issues labelled `lean` and `on hold`.

---

# Deformable surfaces and contact in Organic Engine

**Engineering specification · proposed revision 1 · source baseline `a87e4fe`**

A modeler should be able to make a continuous surface from several patches, fold it against itself, compress it against a compliant support, sculpt a small area, change resolution and play the motion back. A point chosen before those operations must still identify the same material afterward. The engine must explain which constraints it achieved, which it could not meet and what the independent checker established.

Use this spec to plan changes to the general engine. The proposed records and operations below are design contracts. They do not exist in the current API unless identified as existing. All fixture dimensions, thresholds beyond existing project decisions and workload targets are proposals. This is a source review and design document. No benchmark or test outcome is asserted.

## Contents

1. [Scope and decisions](#1-scope-and-decisions)
2. [Engine interfaces and gaps](#2-engine-interfaces-and-gaps)
3. [Shared data and execution](#3-shared-data-and-execution)
4. [Multi-patch surfaces](#4-multi-patch-surfaces)
5. [Regional contact](#5-regional-contact)
6. [Folding and routing](#6-folding-and-routing)
7. [Compression and recovery](#7-compression-and-recovery)
8. [Variable-section cavities](#8-variable-section-cavities)
9. [Sculpting and refinement](#9-sculpting-and-refinement)
10. [Nonlinear motion](#10-nonlinear-motion)
11. [Tools, storage and inspection](#11-tools-storage-and-inspection)
12. [Verification and fixtures](#12-verification-and-fixtures)
13. [Performance and delivery](#13-performance-and-delivery)

## 1. Scope and decisions

### What the engine should support

| ID | Capability | Representative uses | Required evidence |
|---|---|---|---|
| S1 | Persistent multi-patch surfaces | Fabric panels, fluted shells, gussets, seals and recessed panels | A boundary remains coherent through refinement, editing and motion. Seams keep stable coordinates. |
| S2 | Regional contact within and between surfaces | A folded ribbon, bellows, nested packing, gasket seats | Only named regions may meet. A declared seat can require continuous apposition over a prescribed area. |
| S3 | Constrained folding and routing | Threading a band through rollers, wrapping a sleeve, unfolding a pleat | Retained material follows a continuous feasible route with multiple contact and release events. |
| S4 | Coupled compression and recovery | A soft pad under a strap, a deforming bumper, packing inserts | Both participants respond to load, remain within deformation limits and recover on release. |
| S5 | Variable-section passages and pockets | A bent duct, nozzle, flexible liner, blind socket | The requested path, section dimensions, wall reserve, openings and end treatment are measurable independently. |
| S6 | Contact-aware sculpting and refinement | Embossing a seam, editing one ply, carving a channel | A stroke stays on its intended material, refines locally and survives replay or rolls back atomically. |
| S7 | Certified nonlinear motion | Cam-driven clamps, folding packaging, expanding bellows | The independent checker covers the trajectory actually evaluated by the player, including events between keys. |

### Decisions that apply across all seven

- **Recipe first.** Extend the existing authoring model with explicit, versioned capabilities. Preserve Float64 geometry, millimetres, right-handed coordinates, +Z up, seeded generation and deterministic replay. Meshes, spatial indices, solver states and certificates are derived artifacts.
- **Connectivity, material identity and contact are different relations.** A join connects surfaces. A UV split may duplicate a rendering vertex at one geometric point. Two touching plies retain different material points even when their positions coincide. Never infer these relations by a nearest-position search.
- **Use the simplest adequate mechanical model.** Start with quasi-static thin shells and compliant solids. Provide geometric controls for artists. Do not imply accurate stresses, force calibration, manufacturing tolerances or fluid tightness. Inertia, frictional history, permanent plasticity, fracture, topology changes during a clip and general fluid simulation are outside this revision.
- **Separate authoring from certification.** The builder proposes a solution. The checker independently verifies a declared set of properties on an identified representation. Preview, convergence, visual approval and certification are separate states.
- **Preserve existing behavior.** Old part kinds, old contact declarations, old clips, old stored recipes and the locked fixtures retain their semantics. No automatic reclassification of undeclared crossings. Prefer ordinary TypeScript before introducing another compiled path.
- **Avoid special cases for particular objects.** Define charts, boundaries, permitted pairs, constraints and trajectories in the engine. Place named designs, aesthetic settings, fixed layouts and intent-specific controls in consuming projects.

### Two design questions requiring explicit review before enabling new verdicts

1. The current contact policy names two parts. A declaration for two regions on one part is an additive extension to D31 and D32. It needs an explicit checker contract and decision review. Until then, same-part contact experiments can report diagnostics only.
2. A zero-overlap seat is a stricter request than ordinary resting contact. Keep it opt-in with separate measurements. Do not redefine the project's existing 0.02 mm resting-depth threshold or silently apply it to a required seat.

See the [binding plan](../.claude/shipyard/plans/organic-engine.md), [deferred issues](../.claude/shipyard/plans/organic-engine-deferred.md) and [handoff](../handoff/HANDOFF.md). This proposal changes none of those decisions.

## 2. Engine interfaces and gaps

| Current source | What can be retained | Missing behavior and action |
|---|---|---|
| [Contract](../src/contract/types.ts) | Address, Chart, SurfacePoint, RestShape, Carrier, Region, DetailLayer, Obstacle, Mesh and CheckSubject | Preserve existing types for old clients. Add an atlas, material subsets, rest metrics, dynamic constraints and checker evidence alongside them. A rectangular Region alone cannot identify arbitrary disjoint patches or their trims. |
| [Recipe schema](../src/recipe/types.ts), [build](../src/recipe/build.ts), [paths](../src/recipe/paths.ts) | Reading, planning, part expansion, parameter paths, meshing and measurements | Represent bindings and coupled solve groups explicitly before meshing. Separate rest construction dependencies from mutual mechanical influence. Existing declarations reject ordinary self-pairs. |
| [Mesh builder](../src/mesh/builder.ts), [assembly](../src/mesh/assemble.ts), [joins](../src/join) | Weld to an existing vertex, preserve separate parts, compute intersections and join geometry | Assembly concatenates meshes. It cannot infer common material edges. Add declared shared-edge sampling and chart transitions. Supply editable ancestry for new blend bands. |
| [Refinement](../src/mesh/refine.ts), [lookup](../src/mesh/lookup.ts), [pose](../src/mesh/pose.ts) | Conforming edge splits, evaluated addresses and pose transfer | Existing NO_CHART blend regions and borders are skipped by refinement. Keep this protection on old data. A new editable blend needs an actual chart or binding map. |
| [Strip](../src/solvers/strip/index.ts), [obstacles](../src/solvers/strip/surface.ts), [packed rings](../src/solvers/packed/index.ts) | Wrap initialization, obstacle sampling, opening controls, packing order and spatial allowance for relief | Generalize to multiple disjoint contact runs, displaced supports, moving partners, anchors at both ends, nonradial arrangements and reversible changes of order. Keep existing rapid solvers for their supported domains. |
| [Sweeps](../src/carriers/sweep.ts), [section](../src/carriers/section.ts), [hollow](../src/carriers/hollow.ts), [hole](../src/recipe/hole.ts), [fusion](../src/join/fuse.ts) | Shape evaluation, closed wall construction, rounds and subtraction | Add addressable blind pockets, controlled inner profiles, independently measured sections, adapters and terminal patches. A cut through a part cannot cover all of these cases. |
| [Fields](../src/fields), [networks](../src/networks), [reshape](../src/carriers/reshape.ts), [relief](../src/mesh/relief.ts) | Procedural evaluation, masks, detail bounds and smooth displacement | Add intrinsic brush distance, persistent vector edits, coupled shape updates and dependency-aware rollback. A scalar height bound cannot bound arbitrary tangential motion. |
| [Preparation](../src/check/prepare.ts), [crossings](../src/check/crossings.ts), [contacts](../src/check/contact.ts), [topology](../src/check/topology.ts) | Point-ID welding, BVH queries, triangle classification, body handling, manifold and penetration checks | Add subset clipping, signed face ownership, material multiplicity, paired thickness and required coverage. Existing part-level resting tests cannot prove a continuous barrier. |
| [Interval checks](../src/check/interval.ts), [pair tests](../src/check/interval-pair.ts), [film](../src/motion/film.ts) | Fixed-connectivity linear sweeps, moving broad phase, deterministic work limits | Keep the linear fast path. Add bounded curved trajectories and changing active contacts under a fixed permission schedule. Changing bind or connectivity breaks an interval. |
| [Studio](../src/engine/studio.ts), [tasks](../src/jobs/tasks.ts), [packet](../src/jobs/packet.ts), [project store](../src/store/index.ts) | Revisions, history, jobs, parameter trials, viewer packets and last checked state | Extend cache and evidence keys to include bind, policies, path and resolution. The Float32 viewer packet is a display artifact. Keep full-precision geometry for checks. |

**Known regression targets.** The deferred register identifies coarse packing crossings (P61), restricted exchanges of order (P62), displaced sheet rejection (P63), a single run of strip contact (P64), loss of support during release (P65), rough obstacles (P66), distance scope (P67), ineffective order declarations (P68), width-sensitive stretch (P69) and hole, passage and rim restrictions (P70–P79). Preserve original reproducers where available. Use the fixtures in §12 to generalize the behavior. Closing a related fixture does not automatically close a deferred issue.

## 3. Shared data and execution

### 3.1 Proposed records

These are logical records. They specify required meaning independently of serialization or implementation class names. Authoring records contain stable IDs and physical requests. Evaluated records add immutable revision IDs. A session must reject a required feature it does not understand.

| Record | Required fields | Owner and invariant |
|---|---|---|
| Feature set | Schema version, enabled features and versions, numeric policy, seed, algorithm revisions | Recipe. A new feature cannot be discarded by an older reader. |
| Atlas | Surface ID, charts, boundaries, adjacency, orientation, trims, transition maps, corners, declared topology | Rest builder. Faces cover the material domain once. |
| Binding | Atlas revision, reference cells, rest metric, quadrature, boundary samples, material IDs, flank pairs, pinned supports, density, transfer maps | Binder. Immutable during continuous motion. |
| Material selection | Stable ID, atlas revision, chart subset, closed/open boundary semantics, face side, range or mask, complement policy | Recipe. Membership is independent of pose and triangle numbering. |
| Constraint | ID, target selections, relation, frame, unit, requested value or interval, hardness, priority, weight, activation, allowed deviation | Recipe. Required constraints cannot disappear to obtain convergence. |
| Pose | Binding ID, control values, evaluated frames, displacement, active set, loads, achieved quantities and residuals | Solver output. No mutation of rest geometry. |
| Surface snapshot | Existing Mesh plus per-corner material addresses, seam twins, point maps, face roles, parent cells, thickness pairs, provenance and geometric errors | Assembly. Every buffer refers to the same revision and density. |
| Motion segment | Start and end times, bind, trajectory representation, coefficients, control bounds, permission schedule and interpolation version | Motion builder. Correspondence and topology remain fixed on each continuous path. |
| Evidence | Recipe, binding, geometry and motion digests, checker version, thresholds, property list, result per item, error bounds and witnesses | Checker. Reuse only when input and all relevant dependencies match. |

### 3.2 Identity and scale

Maintain four independent keys. A **material address** identifies a persistent patch location. A **geometric point ID** describes connected mesh incidences at one resolution. A **render vertex** carries shading and UV data. A **contact correspondence** pairs distinct material locations over a pose interval. Store triangle and barycentric coordinates as accelerators with a snapshot ID. Refuse a stale triangle reference unless the material address and an unambiguous transfer are available.

Name repeated instances by immutable IDs separate from display labels. Generate variations from the recipe seed, stable feature and instance IDs, rest cell and sample channel. Renaming a feature, reordering unrelated requests, changing thread count or retessellating must not change the field at a fixed address. Preserve older seed behavior under its existing version.

Use the existing coordinate bound and Float64 arithmetic. Express lengths in mm, areas in mm², volumes in mm³, curvature in mm⁻¹, time in seconds and authored angles in degrees. Declare conversions for internal radians. Distinguish physical clearance, approximation error and numerical uncertainty. For an estimated distance d with total certified error e, use [d−e, d+e]. A minimum clearance c is established only when the lower bound is at least c. An upper bound below c is a violation. Otherwise refine or return unresolved. A zero target needs independent coincidence evidence.

### 3.3 Public operations and transaction boundaries

| Proposed operation | Takes | Produces or refuses |
|---|---|---|
| Describe | Feature versions and optional named selection | Capabilities, supported modes, units, defaults, limits and exclusions |
| Bind | Canonical design, shape dependencies, sampling policy | Immutable atlas and material binding, or precise structural issues |
| Evaluate | Binding, pose requests, constraints, optional deterministic work budget | Candidate mesh, achieved values, active regions, witnesses and uncertainty |
| Rebind | Prior binding, topology or density change, transfer policy | New binding and correspondence proof, or refusal without mutating the old revision |
| Inspect | Snapshot, material selections, cut or metric definitions | Typed results with locations, lower/upper bounds and units |
| Trace | Fixed binding, controls over time, interpolation policy | Finite trajectory representation and event brackets, or unsupported motion |
| Check | Snapshot or trajectory and immutable public declarations | Independent itemized report with assurance scope |
| Apply | Expected base, request ID, operations and preview/commit intent | Atomic revision or rejection. Stale bases cannot overwrite current state. |

**Execution order**

1. Parse and canonicalize inputs. Reject duplicate IDs, nonfinite values, mismatched units, invalid masks, unknown operations, missing references and impossible domain order.
2. Build an acyclic graph of rest definitions. Contact dependencies may form cycles. Collect each coupled connected component into one solve group. Disallow circular geometry definitions masquerading as mechanical feedback.
3. Establish charts, attachments, section frames and material bounds. Compute a common boundary schedule from shape, brush, contact and feature sampling requirements. Freeze bind and resolve all selections.
4. Evaluate unloaded shape, authored layers and strokes. Reserve displacement envelopes for early routing. Initialize controls from a reproducible reference state. Apply constraints jointly and recompute displaced obstacles whenever they move.
5. Tessellate the candidate, update broad phase and independently test the actual triangles. If discretization alone breaks a constraint, request a new binding and restart the affected proof. Never edit indices partway through a certified segment.
6. Package the candidate for preview with its status. On release check the exact snapshot and path that would be retained. Atomically associate evidence with that revision. A superseded worker may finish but cannot change the displayed or saved verdict.
7. Store authoring data and results separately. A numerical failure restores the prior checked state. A speculative change remains identifiable as a draft.

### 3.4 Failures and witnesses

Respect the existing distinction between construction status, checker outcome and Studio history. An ordinary builder success supplies a candidate. An invalid input points to a field. Infeasibility requires a contradiction with a stated scope, such as an anchor distance longer than the maximum material reach. Exhausted iterations, a local minimum and a failed route search do not establish impossibility. Report a numerical failure, or an unresolved verification item when bounds are insufficient. A required skipped check withholds certification. Preserve the existing Refusal union and represent checker uncertainty in its report.

Every issue includes stable code, stage, constraint ID, part and patch IDs, request, achieved interval, unit, allowed limit, first conflicting selections, available triangle witnesses, material coordinates, time bracket and recovery guidance. Preserve the engine's witness count limit in the summary. Large diagnostic records belong in a versioned local report. Keep the last checked result separate from any failed request. Do not silently reduce targets, suppress detail, release anchors or change topology.

## 4. Multi-patch surfaces

### S1.1 Surface model

An atlas is a set of oriented parametric patches with explicit shared edges. Support open panels, closed shells, periodic surfaces and surfaces with declared boundary cycles. Each connected component declares expected orientability, number of boundary cycles and genus. Support rectangular charts, trimmed subdomains, periodic seams and triangular end patches. Keep the existing Carrier contract for exact evaluation wherever possible. For a discretely solved surface, declare a separate piecewise evaluator with its interpolation and error bounds. Do not report a triangulated approximation as an exact carrier.

A patch provides position, first derivatives, outward orientation, and curvature or an explicit bound. Its domain includes a rest metric for measuring distances and areas. At singular parameter locations use a regular neighboring chart, an explicit pole rule or a refusal. Sampled placeholder derivatives are inadequate when curvature governs safety.

Each interface has one canonical owner and named incident patches. Store an oriented parameter t in [0,1], ordered endpoints or periodic origin, local-to-canonical maps, continuity class, protected width, subdivision requirements and incident orientation signs. Parameter maps must be invertible and monotone over each declared span. Reversing a traversal must reverse the incident half-edge order exactly once. Boundary edges have one incidence, interior edges have two. At a corner, incident patches must yield one connected fan per topological point. Reject branching or a pinched junction.

### S1.2 Continuity and sampling

| Interface | Required behavior |
|---|---|
| Position-continuous | Both incidents reference the same canonical geometric samples. Preserve intentional creases with independent normal data. |
| Tangent-continuous | Also agree on the tangent plane after applying orientation and parameter maps. Check one-sided derivatives and actual triangles. Use the existing smooth-join limit wherever D31 applies. |
| Periodic | Treat parameter 0 and 1 as one material location with a chosen canonical representation. Unwrap before interpolating, refining, measuring or applying a brush. |
| Fixed perimeter | Retain ordered anchors and protected collar. Displacement fades to zero with specified derivative order. Re-evaluation cannot alter the anchor set. |
| Sliding attachment | Constrain a material location to an explicitly limited rail with an observable coordinate. Keep order, endpoint limits and separation. A sliding contact never grants connectivity. |

Gather split parameters from incident curvature, feature wavelength, crease endpoints, holes, trim intersections, contact borders and the error budget. Take their union in the canonical edge coordinate and propagate to neighboring patches until stable. Evaluate each canonical edge sample once. Produce duplicate chart vertices only when required by attributes. Refuse contradictory endpoint positions, crossing trims, singular maps, unmatched edges, T-junctions or a refinement budget exceeded before conformity.

At each bind store root cell, orientation, rest area and child transforms. Refinement preserves complete parent coverage and disjoint child interiors. Check coverage by overlay in the parent domain, including trimmed slivers, rather than comparing total area alone. Coarsening must preserve feature boundaries, remap selections and bound positional and normal error. An edit changing topology requires an explicit rebind. Where a new cut removes a stroke or anchor, identify the orphaned material and require an explicit discard or reassignment decision.

**Acceptance.** For each component check Euler characteristic 2−2g−b after topological welding, boundary order, fan connectivity and local orientation. Verify seam positions, declared smoothness and address round trips at endpoints, interiors and held-out parameter values. Deleting one edge, duplicating an interior cell with compensating area loss or reversing one transition must be detected. Refining only one incident patch must either refine its neighbor consistently or refuse.

## 5. Regional contact

### S2.1 Authoring model

A rule names two distinct material selections, potentially on the same connected component. Specify allowed face sides, required opposing orientation, optional point correspondence, clearance or coverage target, motion window, slide interval, end treatment and evidence requested. A pairing may involve multiple disconnected intervals. Resolve selectors in rest space. Subdivide or clip triangles that straddle a permission boundary. A face whose centroid lies inside a mask does not have blanket permission.

| Relation | Meaning | Evidence |
|---|---|---|
| Excluded | No nonlocal intersection. Optional positive clearance. Default for unlisted pairs. | Conservative minimum distance, exact intersection class, witness and uncertainty. |
| Near | Strictly positive gap inside a requested interval. | Bounded gap over the specified domain and minimum over nearby unselected surfaces. |
| May touch | Local zero-gap contact may occur. Separation remains acceptable. | Correct side, no transverse crossing, no forbidden overlap, event class. |
| Must touch | A named point, curve, run or area must actually meet. | Coverage in both material domains and lower bound on length or area as applicable. |
| Must seal | A prescribed strip or loop must separate two named regions of free space inside a bounded test chamber. | Must-touch evidence, continuity including endpoints, positive required width and a separate no-bypass proof. |
| Legacy resting | Existing declaration between different parts using the engine's existing policy. | Existing part-based checker and thresholds remain authoritative within their scope. |

Reject empty, identical or overlapping self-selections where a material point would be its own partner. A shared topological edge authorizes its normal incidence only. Exclude immediate topological neighbors from a positive spacing requirement using an explicitly bounded material neighborhood. Still check adjacency for inversion, fold-through and extra overlap. Never exclude an entire connected component, all same-part faces or an entire chart because two regions touch.

A region policy cannot weaken an existing prohibition by accidental overlap. Compile rules to a disjoint partition. Simultaneous constraints on one pair must have an unambiguous intersection. Reject contradictions, ambiguous cross-scope permissions, positive clearance and required contact at the same time, or an undeclared exemption. Distinct parts using an existing resting declaration may accept stricter obligations. During migration keep unsupported combinations unavailable.

### S2.2 Solver and independent classification

1. Build a swept or static BVH over all participating surfaces, including self-pairs. Inflate bounds by local target distance, shape uncertainty and displacement allowance. Track a local feature size so coarse settings cannot skip a small obstacle.
2. Obtain closest vertex-face, edge-edge and coplanar features. On closed solids use the established body classification. On open sheets define the permitted side in the oriented local frame and use two-sided crossing tests. Do not invent a global inside for an open panel.
3. Apply hard separation for excluded pairs. For frictionless unilateral contact require gap g ≥ 0, normal reaction λ ≥ 0 and gλ = 0. A commanded seat also needs an external drive or positional constraint that brings the surfaces together. Allow tangential slip only in the declared range.
4. Evaluate the final triangles independently. Classify disjoint, near, tangent point, coincident run, shared area, transverse crossing, reversed overlap and uncertain events. Inspect both directions and every incident face. Same-facing coincident areas and surfaces that exchange sides through a contact are faults.
5. For exact area contact prefer conforming samples with paired positions and opposite orientation. For nonmatching triangulations, overlay the polygons in a common chart with robust orientation predicates. Require geometric coincidence across the overlap and multiplicity one in each selected domain. A few zero-distance vertices or an aggregate hit count cannot establish area.
6. Report total and required contact measure, uncovered intervals, smallest width, normal alignment, maximum penetration bound, unrequested hit count and witnesses. Keep numeric tolerance, contact width and penetration policy independent.

### S2.3 Barrier test

A sealed surface is meaningful only relative to a declared chamber, separating strip, guarded boundaries, two seed regions and a closure interval. Fix those before evaluating the pose. Check each seed lies in free space on its intended side. Build a free-space partition by robust triangle arrangements or conservative adaptive cell classification. Collapse paired contact faces only in this diagnostic partition. Retain both original material identities.

A confirmed free path between seeds demonstrates leakage. If even the graph treating all ambiguous cells as traversable has no connecting path, separation is established subject to a sound cell bound. Otherwise refine and return unresolved on exhaustion. Use adjacency that cannot miss a thin diagonal route. Test a missing end, interior slit and open control in the same chamber. A guard that closes the route by itself invalidates the fixture. Keep area contact and chamber separation as distinct findings.

## 6. Folding and routing

### S3.1 Request and representation

A flexible band declares its unloaded midsurface, varying width and thickness, material length, edge profiles, minimum bend radius, maximum stretch and shear, anchors, optional rail guides, obstacle selections, required side, allowed order changes and permitted sliding. The author can lock a route class, specify preferred waypoints or leave the route free. A broad sheet additionally needs transverse strain and twist limits. Support independent driving at either end and displacement of the supports.

Use an explicit pair of flanks and resolved edge rounds for finite thickness. Corresponding flank samples share a midsurface address with opposite offsets. Where a normal offset would invert, require an explicit turn patch or reject the bend. Verify minimum nonlocal wall distance as well as paired samples. A zero-thickness sheet is an explicitly different model with no wall-thickness claim.

### S3.2 Route search

- **Bounds first.** Compare anchor separation and required detours against maximum stretched length. Estimate available corridors after offsetting obstacles by the material envelope and clearance. Test bend radius, width, rim space and required order. Distinguish necessary bounds from a constructive path. A narrow section may be bypassed in 3D.
- **Generate candidates.** Use existing strip solutions as seeds for simple supported arcs. Add free spans, multiple disjoint supported runs, bridges over recesses, reattachment, turns on either side of a guide and transitions between moving obstacles. Give each route a reproducible sequence of support ID, side, interval and winding. Keep one candidate per distinct permitted sequence before pruning by score.
- **Fit across the width.** Carry a rotation-minimizing frame along the route, fit both boundaries and interior samples, then solve longitudinal and transverse strains together. A centerline that fits does not establish clearance at an edge. For a folded panel follow a family of cross-sections with consistent material order and bounded shear along the panel.
- **Preserve order.** Use local interval order constraints where projected layers overlap. Reject cycles within an overlap region. An exchange requires a separately demonstrated release and a continuous route around a free edge or through an available opening. A nonoverlapping order request produces an inactive-rule diagnostic. Never swap material labels to create the appearance of a crossing.
- **Choose deterministically.** Hard constraints precede preference scores. Among admissible candidates minimize deviations in route, extension, bend, shear, unsupported length and control residuals. Use dimensionless normalized errors and versioned weights. Break ties by stable IDs. Report the chosen sequence and rejected alternatives. Exhausting the candidate budget means the route is unknown.
- **Verify deployment and reversal.** Record lift-off, first clearance, recontact and support intervals. Track signed tangent change, winding around named obstacles, material length, actual supported arc and unsupported spans. A route may not lose required support for a single intermediate frame. A reverse drive cannot use a different shortcut through material.

### S3.3 Typical refusal distinctions

A band of rest length 100 mm with maximum tensile strain 2% cannot connect two fixed anchors separated by 105 mm. This is a certified reach contradiction. Failure of a local minimizer to wind around a pair of rollers is only a search failure. A user-locked route obstructed by a moving stop is a conflict for that route. A different, free route must be tested separately. The engine must not automatically shorten the strip, thin it, delete a crossing section or unlock the drive.

## 7. Compression and recovery

### S4.1 Model families

| Representation | Degrees of freedom | Required checks |
|---|---|---|
| Rigid or kinematically driven support | Prescribed transformation or motion | No unintended motion. Provide reaction witnesses for coupled partners. |
| Thin shell or band | Midsurface deformation, bending, paired thickness and bounded shear | Positive local metric, flank correspondence, strain limits, retained free edges and no inversion. |
| Closed compliant bulk | Internal cells or a validated reduced deformation basis with a volume measure | Positive local volume, bounded total and regional compression, no exterior crossing or interior inversion. |
| Open surface with explicit proxy | Mapped surface backed by a separately declared virtual base and side walls | Closed, consistently wound proxy with one-to-one boundary map and documented error. Proxy faces have no visible or exported ownership. |

Reject open, hollow or inconsistently oriented inputs to a solid-only solve. A hollow wall may use a shell model or a separately discretized material volume that explicitly subtracts the void. Never use the enclosed air volume as material volume.

Proposed material controls are dimensionless authoring preferences unless an explicit calibrated model is later introduced. Compliance 0–1 (default .5) sets relative resistance, with zero treated as a hard kinematic constraint. Bend and shear preferences 0–1 (.5 each) map to documented positive weights. Redistribution 0–1 (.5) bounds lateral or longitudinal borrowing within support masks. Expose hard limits separately for principal stretches, angle change, thickness, volume ratio, displacement and allowed slide. Store actual mappings, normalization constants and override values in the solver version. No automatic drift of saved designs when defaults change.

### S4.2 Coupled solve

1. Construct the unloaded state after rest edits. Integrate shell rest metric, edge lengths, dihedral angles, thickness samples and oriented cell volumes. Reject singular cells before contact. Freeze anchor frames and reaction support.
2. Assemble one constrained problem per interacting group. Minimize normalized control error, membrane stretch, shear, bend change, local volume error and displacement away from the driven region. Weight surface terms by rest area, line terms by rest length and bulk terms by rest volume so refinement alone does not alter stiffness. Treat anchor and nonpenetration requirements as hard constraints.
3. Update active pairs. Send a proposed correction to both participants at the same material witnesses with opposed directions. A compliant support must influence the following band solve. In a split implementation exchange displacement and reaction until both residuals meet their limits. One-way projection is only a comparison mode.
4. For each proposed increment refit collision bounds. Perform a line search with swept checks, positive oriented cells, shell orientation and minimum-thickness constraints. Reduce the step on a feature change. Prevent accumulated slide beyond the permitted rail length.
5. Recompute contact after bulging or support motion. Stop only when the maximum normalized constraint violation, force-balance or projected-gradient residual, complementarity residual and update size are each below the declared limits. A tiny step with a large remaining error is stagnation.
6. On unloading solve from the same rest reference. Compare load and unload at equal commands, report any branch difference and return to the unloaded coordinates within tolerance. An explicitly selected alternate equilibrium belongs to the request. Cached history alone cannot select it.

### S4.3 Numerical contract

Use positive dimensionless normalization scales per constraint. For the initial test profile target normalized primal and complementarity residuals ≤10⁻⁶, normalized equilibrium residual ≤10⁻⁵ and normalized increment ≤10⁻⁶. Report actual dimensional violations as well. These are solver stopping proposals, never substitutes for geometric checks. Start with 8 nonlinear steps per drive increment, 10 line-search reductions per step and 4 levels of drive subdivision. Record budgets in the request and expose progress. Reaching a limit produces an unresolved or numerical result with the best feasible checkpoint identifiable separately.

Track extrema of the principal stretches, local area ratio, minimum signed cell Jacobian, volume ratio by region, minimum paired thickness, load displacement, induced displacement and recovery error. Use closed-surface signed volume only for a verified closed oriented domain. Compare it against a cell sum or independent section integral. A near-constant global volume cannot excuse a locally inverted or collapsed cell.

## 8. Variable-section cavities

### S5.1 Construction modes

- **Blind pocket.** Replace an interior disk of a host chart with a rim, a connected lining and a terminal disk. The external free-boundary count and genus stay unchanged. A surviving face across the mouth is a defect even when hidden.
- **Through passage.** Remove two declared disjoint disks and connect the boundary cycles with an oriented lining. Declare which components are connected. On one closed orientable component this adds a handle and reduces Euler characteristic by two. Connecting two components has different component and genus counts. Compute the expected result from the declared surgery.
- **Standalone hollow sweep.** Retain the existing hollow carrier for regular offsets. For independent inner and outer controls, build two compatible sweeps and explicit transition rims. Declare which end faces close material and which openings carry a void.
- **Open liner.** Expose an explicitly bounded sheet with attachment loops for subsequent assembly. It remains an intermediate object with no closed-volume claim until the required loops are consumed.

Separate the path, sectional shape, wall thickness, rim and end treatment. Each interface exposes signed ring order, angular seam, tangent frame, allowed movement, sampling schedule, orientation and ownership. Editing the station perimeter cannot silently widen a locked mouth. Editing a wall behind the lining cannot silently consume a neighboring solid.

### S5.2 Path and sections

| Parameter | Domain and convention | Constraint |
|---|---|---|
| Path | Ordered 3D control points or endpoint frames and offsets, positive arc length in mm | Choose independent controls. Fixed endpoints and a length shorter than their chord are inconsistent. |
| Station | Strictly increasing normalized arc coordinate u in [0,1] | First ring at 0, final ring at 1. Adapter length consumes path arc. Terminal extent is reported separately. |
| Frame | Explicit initial transverse axis, transported basis and unwrapped twist angle | Reject parallel initial direction, zero tangent, unresolved reversal or unexpected frame flip. |
| Smooth contour | Positive perimeter or area or principal dimensions, aspect >0, optional rounded polygon or superellipse | Choose one scale constraint and independent shape parameters. Additional locks require a feasibility solve. |
| Sectors | Arbitrary ordered angular supports, offsets, widths, taper, flattening and local turns | Preserve material order and a simple oriented contour except for explicitly paired apposition. Resolve periodic wrap. |
| Wall | Required minimum material thickness, optional thickness profile and clearance behind the wall | Measure perpendicular and nonlocal minimum distances. A difference in radii is only an initializer. |
| Ends | Independent adapter lengths, round radii, terminal offset, tilt, recess and cap mode | Fit within the allocated envelope and avoid patch singularities. |

Fit a smooth path, integrate speed, invert the arc function and evaluate stations at measured distances. If length is driven, solve an explicit free parameter with a documented bracket. Reject incompatible end frames or unreachable length. Parallel transport the initial basis, then apply prescribed twist and local section rotation. Track the angular origin continuously across rotations. Report orientation as unobservable when a circular unmarked contour makes local rotation indistinguishable.

Interpolate positive section dimensions with bounded shape-preserving curves. Apply sector fields in the transported frame. For a target circumference P, integrate the smooth closed contour length Q after shaping and scale by P/Q. For a target area A and current area B, scale both transverse coordinates by √(A/B). Re-evaluate at intermediate stations. Strongly flattened contours need explicit opposing splines with finite lateral turns. Avoid a single radial function when one ray intersects a fold more than once.

The junction from the mouth to the first independently commanded ring is an annular adapter. Match the endpoint positions, angular correspondence and specified tangent continuity. The lining between rings is a chain of annuli. A blind end uses distributed closure patches with finite area and bounded valence. Avoid stacking a row of vertices at one pole. Keep addressing through the adapter and across the end transition so that placements, selections, relief and strokes can operate there.

### S5.3 Clearance and measurements

Check curvature radius against the enclosing section and reserve as an early conservative screen. A screen failure alone need not prove impossibility for asymmetric profiles. Test the complete swept surface, nonadjacent spans, wall-to-host distances and contacts independently. Test reachability through the interior in the declared open pose. A designated pinch may close a channel without changing material topology. Check flow-space connectivity separately from sheet connectivity.

Report path arc, endpoint chord, terminal extent, minimum bend radius, twist, station positions, section area, smooth and detailed perimeter, principal spans, orientation, opposing gaps and minimum wall thickness. Reconstruct cuts from final triangles as well as from the authoring evaluator. Disambiguate remote intersections of the same plane by ring identity and material adjacency. Do not select the largest loop by default.

## 9. Sculpting and refinement

### S6.1 Stroke contract

A stroke is an ordered rest-space edit. Store its stable ID, algorithm revision, target selection, bind provenance, coordinate frame, brush type, radius in mm, strength, signed distance in mm, falloff, spacing, pressure samples, input path, protected masks, symmetry transform, seed and layer order. Separate authored edits from transient compression. Record pick side and surface orientation at input. A world-space cursor hit alone is insufficient to replay an edit.

Initial brush operations are normal push/pull, tangential grab, smooth, inflate, pinch, mask and erase. Use a proposed brush profile of radius 5 mm, strength .3, maximum displacement per stamp .25 mm, sample spacing .2 radius and a compact falloff with zero value and derivative at the radius. Constrain spacing to resolve the narrowest enabled feature. Convert pressure once using a versioned curve. Normalize stroke accumulation by arc distance so playback is independent of pointer event rate.

### S6.2 Spatial support and transfer

1. Pick the intended side on the current snapshot. Inverse-map the hit to the rest chart. Reject a singular or ambiguous mapping. Transform a posed displacement back through the local deformation basis and record the resolved rest vector.
2. Compute intrinsic distance on the connected material surface within the brush radius. Use chart metrics or a mesh geodesic approximation with a declared error. Cross an ordinary seam through its transition map. Stop at protected borders, masked discontinuities and blocked interfaces. Contact alone never creates a traversal edge.
3. Build a target displacement field. Smooth or pinch within the selected component using area-aware weights. Preserve pinned landmarks and explicitly locked volume or thickness. Symmetry means an extra mapped stroke on a declared counterpart, never an implicit Euclidean neighborhood.
4. Estimate bounds on displacement magnitude, local gradient, curvature and minimum feature width. Recompute obstacle bounds for tangential edits as well as normal offsets. If a stroke requires an overhang, use a geometric displacement representation with injectivity checks. Unsupported folds must fail visibly.
5. Apply the edit to the unloaded design, resolve all coupled contacts, then independently check affected regions and their neighbors. The opposite side may move mechanically even when its authored field is untouched. Report the two effects separately.
6. Record the whole gesture as a single transaction. Undo restores the prior recipe, layer order, sampling and bind. Retain an acceleration cache only if replay from original strokes produces equivalent results.

### S6.3 Adaptive resolution

Use the stricter of edge length, normal variation, chord error, feature wavelength, thickness and contact requirements. For a circular arc of radius R and allowable sagitta e with 0 < e < R, the chord limit is 2√(2Re−e²). A point sample of curvature is only a heuristic unless it bounds the full span. Start with at least eight intervals per minimum post-deformation wavelength and six across a resolved half-turn or narrow feature. Report achieved density and geometric error separately.

Refine material cells with deterministic split order. Propagate across shared edges and periodic seams. Synchronize required contact correspondences or recompute their overlap map. Keep geometric connectivity distinct across contacting faces. Verify child coverage, masks, displacement integrals, layer bounds, thickness partners and attachment order. Re-evaluate derived geometry instead of interpolating stale shading vertices. Protect existing unaddressed blends until an explicit rebind supplies ownership.

Accept coarsening only if held-out surface, normal, silhouette and contact errors remain inside the declared bounds. Never drop a thin region to meet a triangle cap. If the required resolution exceeds a budget, identify the smallest unsupported feature and offer a separate lower-detail request. Do not silently alter the saved stroke.

## 10. Nonlinear motion

### S7.1 Scope of a certificate

A certificate applies to a precise trajectory, connectivity, time interval, arithmetic policy and set of properties. A set of checked keyframes does not establish the interval between them. Distinguish three representations.

| Representation | Admissible proof | Playback rule |
|---|---|---|
| Piecewise linear | Existing linear checker for supported inputs, extended regional checks when enabled | Play the exact vertex interpolation that was checked. No smoothing afterward. |
| Piecewise polynomial | Authoritative control coefficients per vertex or patch, interval bounds and robust subdivision | Evaluate the same basis, segment times and endpoint convention in the player. |
| Procedural or solver-driven | A verifiable enclosure of its trajectory or a separately frozen approximating track with a declared fidelity bound | State whether the checked object is the original motion or its approximation. Unsupported arbitrary callbacks remain preview-only. |

A topology edit ends the current continuous segment. For motion across a resolution change, retessellate both endpoints and the path on one common fixed binding, then recheck. Otherwise present an explicit discontinuous edit with independent still checks. A change of correspondence at a sliding contact is an event in material space, never a change of the underlying mesh topology.

### S7.2 Conservative interval procedure

1. Freeze the ordered master time domain, endpoint inclusion, active drives and possible contact pairs. Use a consistent partition such as half-open subintervals plus the final instant. Check both one-sided limits and the event itself at each policy boundary. A permission enabling contact after impact is too late.
2. Bound every vertex trajectory over the interval. For a Bézier segment use the convex hull of its controls and exact subdivision or outward-rounded bounds. For a twice differentiable path with a verified acceleration bound M in mm/s², maximum deviation from the endpoint chord over duration h is at most Mh²/8. Add certified evaluator, representation and arithmetic errors. Never estimate M solely from sampled accelerations.
3. Build swept boxes for faces and edges. For an affine triangle with bounded vertex deviations, the largest vertex error bounds the displacement of any fixed barycentric point from the linearized triangle. For two surfaces sum their error bounds. A linear minimum clearance greater than the required floor plus this sum excludes the pair. Reuse the existing linear checker only when its actual proof covers the expanded requirement.
4. For remaining pairs bound vertex-face and edge-edge events, coplanar overlap, local inversions, adjacent fold-through and surface entry. Use interval orientation or polynomial root isolation where appropriate. Check signed shell Jacobians and cell volumes through time. Include endpoints, multiple roots, zero relative speed and grazing contact. A swept box overlap alone cannot establish collision.
5. For persistent exact seating, prove paired motion identity on the interval, for example by matching polynomial coefficients after reparameterization. Separately bound normal opposition, support overlap, required width and partner mapping. A positive error band around two independent paths cannot establish exact coincidence. For sliding, certify each overlap partition and split at a change of partner, support or ordering.
6. Subdivide the most uncertain pair or time span, using stable tie breaking. Bound the nonlinear remainder again on each child. If a rule requires a barrier throughout motion, certify continuous strip coverage and the absence of a bypass throughout each interval. Otherwise restrict the barrier claim to named poses.
7. Return the covered time set, earliest confirmed fault, unresolved brackets, event types, witness features, depth and work used. Do not round away an unresolved interval. Budget exhaustion may leave a shorter certified prefix. The full motion has no certificate while any required interval remains undecided.

### S7.3 Display fidelity

For skinning, reduced meshes and compressed animation, measure deviation on all affected parts including cut walls and blend patches. Retain the existing D33 fallback rule. A visual tolerance alone cannot protect a smaller contact gap. When an approximation could reverse a decision, check the displayed track separately or play the certified exact track. Record float conversion and interpolation error. An export or renderer that recomputes tangents, eases time or changes vertices must establish the equivalence of the new path before reusing any assurance.

## 11. Tools, storage and inspection

### 11.1 Authoring and compatibility

Propose a new recipe format for designs that require any of S1–S7. Keep the existing format-1 reader, writer, seed behavior and locked geometry. Dispatch by version before reading feature data. A future reader can project a format-1 asset into the common internal plan without changing its stored representation. Do not automatically save an upgraded asset. A downgrade may emit the old format only after proving the design uses its expressible subset. Otherwise explain the unsupported fields.

Use a descriptor for each property with stable path, type, unit, allowed range or enumeration, default, edit dependencies, invalidation scope, interpolation mode and cross-constraints. Reject contradictory locks. For a constrained target report both requested and achieved values. A real-time preference can adjust only a documented soft target. Persistent IDs survive renames. Deleting an object referenced by a constraint, stroke, clip or selector must return a dependency list or require an explicit atomic replacement.

Suggested ownership inside the existing source tree follows. All new names are proposals.

| Location | Responsibility | Boundary |
|---|---|---|
| [Contract](../src/contract) | Serializable descriptors, numeric policy, capability versions and evidence records | No solver or viewer imports |
| [Recipe](../src/recipe) | Version dispatch, schema, part descriptions, stable paths, canonicalization, dependency planning and migration | Reject malformed requests before allocation or solve |
| [Carriers](../src/carriers) and [mesh](../src/mesh) | Patch and cavity evaluation, edge sampling, material maps, remeshing, transfer and assembly | No verdict authority. Keep exact and discrete evaluation distinct |
| [Solvers](../src/solvers) | Route candidates, mechanical coupling, active constraints, continuation and residuals | Read the public geometry contract, emit candidate data and diagnostics |
| [Fields](../src/fields) and [networks](../src/networks) | Versioned rest-space effects, intrinsic masks, bounded strokes and sampling demands | No renderer state in authoring data |
| [Motion](../src/motion) | Fixed-bind trajectory construction and playback representation | Provide inspectable coefficients or verifiable bounds |
| [Checker](../src/check) | Independent domain coverage, contact, deformation bounds, intervals and certificates | Keep the existing solver import prohibition, including transitive imports |
| [Jobs](../src/jobs), [engine](../src/engine) and [store](../src/store) | Scheduling, deadlines, transactions, capability negotiation and cache lineage | Never promote stale, partial or preview records |
| [MCP](../src/mcp/server.ts), [viewer](../src/view) and [sliders](../src/sliders) | Surface tools, inspection, previews, undo, selection and release workflows | Consume identical revisioned data. No independent geometry mutation |

### 11.2 API integration

Extend the existing operations rather than introducing a separate application protocol. Describe the negotiated feature set in each project. If an existing operation cannot represent a query without silently changing meaning, introduce an explicitly versioned variant. Expose the same typed contracts to headless tools and the local viewer.

| Existing entry point | Proposed addition |
|---|---|
| describe, inspect | Supported recipe revisions, features and exclusions, bind ID, surface graph, named material sets, control descriptors, drive limits and unresolved dependencies |
| apply_edit, run_script | Create or amend a patch, interface, selector, constraint group, stroke layer or path. Preserve base checks, dry run, existing script isolation and one revision per atomic edit. |
| measure | Selection-to-selection clearance including same-part regions, local strain, redistribution, seat width, support arc, wall thickness, circumference and volume. Return witness addresses, bounds and units. |
| section, render | Connected cuts, all loops in order, per-branch owner, contact class, normals, clipping, position and error overlays. Preserve precision of the measurement input independently from raster output. |
| sliders, clips | Distinguish fixed-bind continuous controls from rebind controls. Surface conditional ranges, actual active limits, path representation, release events and interval coverage. |
| validate | Report per-property still and motion results for an exact revision. Support independent audit of a saved evidence bundle. Return unresolved on unsupported or incomplete evidence. |
| history, checkout, human_notes | Store the request and disposition separately. Preserve rejected attempts, compatible undo, human comments and links to the precise revision and view. |

A typical headless transaction reads supported features, inspects the base and bind, proposes a dry run, examines constraint residuals, applies against the unchanged base, requests checks and reads evidence for the returned revision. If a worker finishes after another edit, retain its diagnostic under the old revision only. A client must not infer approval from a completed job, an HTTP success or a generated mesh.

### 11.3 Storage and invalidation

Use canonical sorted object keys, stable array order where semantically ordered, explicit normalized units and documented Float64 serialization. Include feature and solver revisions in derived keys. Store binary array types, byte order, counts, offsets and content digests. Validate sizes and bounds before allocation. Keep the full-precision snapshot separate from [packMesh](../src/jobs/packet.ts), which prepares a display mesh and Float32 arrays. Where display faces are expanded, return an explicit picking map back to source triangles.

| Change | Required invalidation |
|---|---|
| Rest shape, boundary ownership, scale or atlas transition | Rebind affected components and mates. Recompute pose, motion, cuts and checker evidence. |
| Sampling, feature footprint or new trim | Recompute affected subdivision and transfers. Renew full connectivity-dependent motion evidence. |
| Pose drive or mechanical preference | Reuse rest binding only if its error envelope holds. Update coupled group, surrounding broad phase, affected measurements and interval proof. |
| Contact policy or declared clearance | Recompile pair partitions, reroute or resolve as necessary, invalidate all dependent verdicts even when positions coincide. |
| Stroke, relief or mask | Recompute bounds, affected cells, contact partners, geometry and derivatives. Rebind if resolution requirements change. |
| Camera or overlay | Viewer state only. Measurements tied to the camera or cutting plane need new view evidence. |
| Checker version or tolerance | Invalidate relevant certificates. Keep geometry only when its construction policy was unchanged. |

Store an immutable release manifest containing recipe digest, environment, numeric precision, seed map, algorithm revisions, bind and transfer digests, mesh and trajectory digests, policies, test results and unsupported ranges. An export that changes topology, unit convention, precision or interpolation needs round-trip checks. Preserve material correspondence in a sidecar or explicitly label it display-only. Never weld contact partners during export.

### 11.4 Local diagnostics

Provide a single snapshot selector for the view, material tree, status, cuts and metrics. Include orbit, orthographic views, section through a selected witness, reverse-side view, wireframe, normals, rest ghost, anchor and seam overlays, selected material route, declared versus actual contact, stretch and thickness heat maps, and active solver residuals. Show a timeline of contact events, the first uncertain bracket and the ability to inspect either side of it. Expose support and inactive constraints. Color must not be the sole carrier of state.

Build cuts from final triangles with robust treatment of coplanar and grazing cases. Follow shared-edge connectivity. Preserve opposite plies even when projected points coincide. Report isolated tangencies, open paths, closed loops, orientation and material order. Label any artificial display cap. Also offer an unwrapped material view for periodic inspection, motion of fixed markers and side-by-side comparison at equal camera and scale.

## 12. Verification and fixtures

### 12.1 Independence and common test policy

Use only procedural geometric fixtures. No downloaded asset, special model, DCC application or network service is needed. Provide a fixture recipe, analytic expectation or independently constructed reference, explicit units, expected outcome, tolerances and failure witnesses. Freeze the inputs before testing. Keep tests for intended success, deliberate failure and genuinely undetermined results separate.

The checker may consume the public contract, independent inspection utilities and the existing allowed dependencies. It must not read solver candidate rankings, cached collision conclusions, private solver stencils or its own expected answers from a builder. Use independent reconstruction of selected faces from rest-domain definitions. Recompute contact and motion evidence. Where an analytic derivative or enclosure is supplied, verify its coefficients or bounds independently or restrict the assurance claim to the delivered triangulation.

For the following synthetic workloads, start with these test settings. They are fixture requirements, not universal defaults.

| Property | Proposed initial criterion |
|---|---|
| Geometry | No unintended boundary, nonmanifold fan, inversion, invalid face, missing cell, duplicate patch or unresolved mandatory address. Shared geometric samples have identical coordinates. |
| Smooth interface | One-sided tangent-plane mismatch ≤2° on the smooth fixture. Retain applicable engine limits independently. |
| Material replay | Rest address round trip ≤10⁻⁵ mm on regular analytic fixtures. Geometric IDs may be rebuilt on rebind. The material location and side must agree. |
| Shape targets | Independent path length, area, circumference and principal dimensions within 0.5% where commanded. Compare held-out stations and report integration error. |
| Contact | For fixtures requesting clearance use 0.1 mm unless overridden. Distance enclosure width ≤10⁻⁵ mm on analytic controls. A required exact seat uses coincidence and coverage tests in addition. |
| Bands | Maximum developed-length change 2%, minimum free thickness 90% of request, no local reversal or duplicated material. Test alternate limits separately. |
| Soft supports | In the volume-preserving test, relative volume change ≤2%, every cell retains positive orientation and unload error ≤0.01 mm. Compare per-region extrema separately. |
| Resolution and order | Run baseline and half edge length. Require matching mandatory classifications, coverage and branch counts. Report bidirectional surface error and maximum local residual. Reorder faces and unrelated requests. |
| Determinism | Same versions, hardware and settings reproduce canonical recipe and geometry bytes in cold and warm runs. Across supported platforms declare precision bounds and compare topology and decisions. Do not hide threshold ambiguity. |

### Cross-feature obligations

| Combination | Additional obligation |
|---|---|
| S1 + S2 | A declared join is traversable in material space. Coincident contact is not. Relabeling one as the other must fail even with unchanged positions. |
| S2 + S3 + S4 | A moved support invalidates both the route and the previous clearance estimate. Refit and iterate to a common state, then verify it independently. |
| S2 + S5 | A seated internal wall can change reachable free space without changing connected surface topology. Return both findings. |
| S1 + S6 | A brush crossing a periodic or blend seam has one material footprint. A stroke across a deliberately sharp edge obeys the explicit crossing policy. |
| S3 + S6 | A displacement that changes width, bend radius or available slack triggers route reevaluation, even if the edited surface has no contact at rest. |
| S4 + S5 | Compression of a hollow object conserves or bounds its wall material under the chosen model. The void is measured independently. |
| S6 + S7 | A stroke or remesh during clip authoring invalidates earlier interval evidence. Rebuild the path on a common binding before restoring continuous playback. |
| S2 + S7 | Exact seating during sliding needs moving coverage, permitted partners and endpoint continuity. Certifying separation on unrelated pairs cannot establish the seat. |

### 12.2 Required test inventory

Dimensions below are in mm unless otherwise indicated. Planar fixtures can be embedded by a rigid transform. Repeat applicable fixtures rotated, mirrored with corrected winding, translated, and scaled with proportionally scaled physical targets. Keep fixed engine tolerances explicit when comparing scale changes.

| Fixture | Construction and positive check | Deliberate fault or controlled variant |
|---|---|---|
| F01 · mismatched panels | Join two 40 × 30 rectangles along the 30 edge. Request 5 divisions on one side and 8 on the other. Resolve both schedules through a single ordered edge. Check the interior point set, one boundary cycle and planar normals. | Reverse only one mapping, delete a child or substitute a coordinate-matched unwelded point. Identify broken incidence. |
| F02 · periodic sleeve | Cylinder radius 10 and length 50 with a periodic chart. Place markers on both sides of the seam. Split and coarsen the marker neighborhood. | Move one seam twin, double-apply a stroke or skip a wrap interval. Catch gap, duplicated material or a field discontinuity. |
| F03 · curved junction | Join four patches of a radius-25 cylinder with different UV speeds. Re-evaluate the same held-out angles across resolutions. | Pinch a corner fan or perturb one smooth tangent while preserving position. A deliberate crease with the correct label is a separate control. |
| F04 · folded strip | One continuous sheet with two opposed 20 × 10 panels connected by a remote return. Give one panel a raised 10 × 8 flat seat with rounded shoulders. Drive from a gap of 1 to exact contact at the seat. Verify distinct IDs, known area 80 mm², opposing normals and unchanged return. | Shift the contact patch beyond its permission, fuse points, insert a crossing or reverse the contact face. The identical pose without permission must fail. |
| F05 · annular seat | Two opposing planar annuli of radii 10 and 12 between chamber guards. Require area 44π mm² and separation of inner and outer seed regions. Include an open control with 0.2 gap. | Remove a narrow angular sector, tilt one surface or open a radial slit. Even a small bypass defeats the barrier claim. |
| F06 · threshold ladder | Parallel plates with gaps 0.2, 0.1, 0.099 and 0.001. Test the 0.1 floor and a separate near interval. Use exact coordinate fixtures at equality. | A tiny positive gap cannot satisfy must-touch. An uncertainty interval straddling the floor remains undecided until resolved. |
| F07 · two rollers | Parallel rollers radius 10 with centers 40 apart. Route a 4-wide, 1-thick band at the common external tangent with 90° supported midsurface arcs on each end. In transverse view enter at the leftmost point of the first roller, cross above the two centers and leave at the rightmost point of the second. Fix the endpoints on the 10.5 radius and set rest length to 40 + 10.5π. Verify two runs and the bridge. | Raise a stop into the bridge. Lock the obstructed route, then admit an alternate route with extra rest length. Report the distinction. |
| F08 · reachable length | Straight 100 band with a 2% extension limit. Drive anchors from 100 to 101 apart. | Request 105 separation. Demand an explicit 102 maximum-reach witness. Budget exhaustion on an unrelated routing case must produce a different status. |
| F09 · order change | Two narrow bands overlap in projection. Move one clear of the other's free end, exchange order, return and reverse. | Exchange through the occupied band without release. Test a three-band local cyclic order and an order request between disjoint bands. |
| F10 · pad and platen | Closed 40 × 40 × 20 pad with base fixed, sides free, driven down 2 by a flat platen. Measure lateral spread, volume, reaction proxy and recovery. | Lock all lateral movement while demanding constant volume under full-face compression. Establish the contradiction under fixed footprint and height bounds. Reject an open cell. |
| F11 · coupled loading | Drive a finite band into a rounded compliant pad. Compare compliant, rigid and one-way modes on identical controls. Both deformable participants must show response above numerical noise. | Suppress one reaction or invert one internal cell while preserving total volume. Inspect both effects independently. |
| F12 · straight sleeve | Radius-10 inner circle over length 100, offset outer radius 12. Check inner perimeter 20π, area 100π mm², thickness 2 and prescribed openings. | Change only one interior station perimeter. Verify upstream locks. Duplicate a ring or reverse the inner winding. |
| F13 · elbow | 90° circular centerline of radius 50, section radius 5, wall 1. Measure arc 25π, chord 50√2 and stable frame. The arc and chord refer to the centerline. Replace circle with ellipse to observe twist. | Force a tight turn and separately a distant collision between nonadjacent spans. Require the correct failure location. |
| F14 · socket | Blind circular recess in a panel with a rounded adapter, constant middle section and a distributed terminal disk. Check one boundary replacement and a clear path to the end. | Leave a face across the opening, create a second lining, reverse the terminal ring or exceed the host thickness. |
| F15 · variable banks | Straight 80 duct. Set circumference at u=0,.25,.5,.75,1 to 40,55,35,60,40. Change opposite sectors asymmetrically, then flatten one pair while preserving P. | Test an under-resolved side turn, incompatible area and perimeter locks and two crossing contact bands. |
| F16 · nearby plies | Two unconnected sheets 0.2 apart. Apply a radius-5 stroke to only one, oriented away from its neighbor. Repeat with the layers connected by a remote fold. | Euclidean selection would edit both. Verify zero authoring change on the second selection. Drive an opposing stroke into collision and verify rollback. |
| F17 · seam emboss | Center a layer on F02's periodic seam. Use wavelength 4 and check spacing ≤0.5 along the signal. Refine, replay, mirror and undo. | Exhaust the sample budget, remove a parent reference or corrupt a stroke's chart. A partially applied edit cannot survive refusal. |
| F18 · nonlinear crossing | Translate a small rigid triangle parallel to a larger plate at z=0 with overlapping projection and z(t)=1−8t(1−t), 0≤t≤1. For this intersection-only fixture set the positive spacing floor to zero and forbid undeclared contact. Endpoints are clear, midpoint z=−1. Bracket both crossings at (1±1/√2)/2. | Compare constant z=1 and the tangent case z(t)=(2t−1)². Only the latter has one zero-speed contact. Distinguish permitted tangency from impact. |
| F19 · moving seat | Give two coincident opposing polygons exactly the same cubic translation. Require continuous apposition, fixed measure and stable identities. | Add a small independent mid-interval bump to only one trajectory while keeping endpoints identical. Catch the loss of contact. |
| F20 · invalidation | Open a stored baseline, issue two edits, finish the older job last, undo, restore and reload. Compare live, headless and stored digests. | Change only the contact policy, then only the checker version. Neither old certificate can transfer. Corrupt buffer lengths and motion IDs. |

For F04 the flat support is larger than the intended contact region. The rounded shoulders are outside the rectangular contact patch. Check the flat area and the shoulder separation independently. The contact strip and the nonlocal clearance floor require a declared transition region with positive separation approaching zero at the seat edge. Apply the same transition rule to any prescribed release. Never demand a strictly positive constant gap arbitrarily close to continuous contact.

### 12.3 Integrated release exercises

**I1 · folding carton insert.** Build an anchored multi-patch pleat over two rounded guides and a compliant insert. Predeclare the folded order. Close, release the first guide, take up slack over the second, place a local embossed mark and reopen. Compare at two mesh densities with and without the mark. Require material conservation, two distinct support runs, a measurable two-way response, no missed interval and identical restored selection. Exercise S1–S4, S6 and S7.

**I2 · flexible reducer.** Build a curved variable-section sleeve, attach a flange with an annular seat, and emboss one quadrant away from the contact edge. Apply a nonlinear clamp stroke to a compliant gasket, then unload. Keep a separate interior clearance constraint. Verify the material topology, achieved perimeter, seal chamber, reaction, stroke locality, playback and replay. Remove a sector of the seal and independently introduce an intermediate obstruction. Exercise all seven systems.

For each exercise freeze the fixture version, control paths, tolerances and expected disposition before tuning. Compare analytic input, candidate and checked mesh, then presentation and exported geometry. Sample at least 21 poses for inspection and refine near events. Require interval evidence separately. Record any rejected intended success as lost capability even if the fallback is safe.

### 12.4 Regression obligations

Keep the current [checker import guard](../test/check/imports.test.ts), [crossings](../test/check/crossings.test.ts), [linear intervals](../test/check/interval.test.ts), [strip](../test/solvers/strip/strip.test.ts), [packing](../test/solvers/packed/packed.test.ts), [opening tests](../test/recipe/openings.test.ts), [motion](../test/motion/motion.test.ts), [sliders](../test/sliders/sliders.test.ts), [history](../test/store/store.test.ts), [MCP](../test/mcp/mcp.test.ts) and [locked shapes](../test/locked/locked.test.ts). Extend import isolation to every new checker entry point. Introduce independent malformed-fixture construction so failures can be planted without relying on the solver to produce them.

Each feature needs unit, integration, numerical boundary, corruption, deterministic replay and user-facing inspection cases. Retain minimized failing seeds. For each future run report the exact command, exit code, number run and failed, commit, fixture revision, hardware, enabled features and any skipped assertions. Do not rewrite locked outputs to accommodate a regression. Visual review covers irregularity, perceived continuity and usability separately from numeric evidence.

## 13. Performance and delivery

### 13.1 Budgets and instrumentation

Honor the shared four-core limit in [pool](../src/jobs/pool.ts). Schedule preview, full checks and background certification against the same resource budget. Use deterministic work accounting for reproducible outcomes. Treat wall-clock expiry as interrupted work, never as evidence about the geometry. Retain the D20 response target of 5 seconds, full check target of 60 seconds and job limit of 5 minutes. Keep D38's under-one-second interaction goal and latest-request behavior. Expensive preview modes report measured latencies and pending state.

Cache chart coefficients, rest metrics, shared-edge schedules, curvature bounds, intrinsic neighborhoods, pose-independent field terms and acceleration structures. Refit dirty spatial bounds and include moving neighbors. A region that previously had no contacts can acquire new ones. Invalidate on broadened motion bounds or stale feature envelopes. Preserve a full rebuild path and compare it against incremental evaluation in regression tests.

Measure at 10k, 30k and 100k working triangles with sparse and dense contact. These are workload sizes, not finished asset budgets. For each report cold bind, peak resident memory, warm edits, candidate count, visits per pair, solver and line-search iterations, BVH rebuild/refit, proof subdivisions, unresolved fraction, encoding, transfer and time to visible presentation. Use 300 warm edits and report median, p95, maximum and cancellation latency. Include the worst unresolved job. Record hardware, compiler, runtime and browser versions. Keep existing finished-asset caps and explicitly requested limits intact.

Expect broad-phase cost to depend on overlap, potentially approaching quadratic work. Record per-stage cost and choose smaller local representations or improved conservative bounds before reducing scope. Rust/WASM changes require measured evidence of a bottleneck and equivalence tests against the reference path. A performance optimization cannot change contact permissions, solve tolerances or identity.

### 13.2 Implementation sequence and decision gates

| Phase | Prerequisites | Intended output and exit evidence |
|---|---|---|
| G0 · independent contracts | Current engine baseline | Version and migration design, public evidence format, analytic fixture oracles, checker ownership review, explicit regional policy decision. Preserve old project behavior. |
| G1 · material topology | G0 | S1, shared edge sampling, transfer and seam observers. F01–F03 and the identity portions of F20. Refuse unaddressed edits. |
| G2 · regional still contact | G1 | S2 membership, pair policy, contact coverage and chamber tests. F04–F06. Preserve old part-contact semantics. No motion claim. |
| G3 · motion foundation | G1–G2 | S7 polynomial and linear bounds, event witnesses and changing contact support. F18–F19 plus budget, stale and representation controls. |
| G4 · routing | G1–G3 | S3 with rigid guides, multiple runs, order changes and reversal. F07–F09 with continuous proof or explicit unsupported trajectory. |
| G5 · compliant response | G2–G4 | S4 bulk and shell models, coupled corrections and recovery. F10–F11 plus rerun routed contacts against moving supports. |
| G6 · cavity geometry | G1 for basic geometry, G2–G3 for interacting or moving walls | S5 rings, adapters, sections, pockets and independent measurements. F12–F15. Basic static work has no dependency on the bulk solver. |
| G7 · authoring and refinement | G1–G2 for isolated strokes, G3–G6 for joined workflows | S6, constrained edits, chart transfers, material-aware picking and complete rollback. F16–F17 plus displaced routing and cavity rechecks. |
| G8 · release integration | G0–G7 | F20, both integrated exercises, compatibility suite, inspection and export round trips, timing and capability matrix. Reproduce results from a clean checkout. |

The first proof should combine **F01, F04 and F18**. Together they distinguish three concepts that are easy to confuse in an organic modeler. A seam must stay joined, a contact must stay separate in material space, and clear endpoints can conceal a collision. Establish those distinctions before scaling up the coupled solve.

### 13.3 Definition of done

Publish a capability matrix identifying supported representations, reference fixtures, numeric ranges, adverse cases, proof scope, unsupported combinations, expected costs and diagnostics. A feature may be exposed as an experimental preview before all gates are complete only with an unambiguous status. It cannot inherit a stronger verdict from a neighboring feature.

A release candidate requires all mandatory positive cases within their stated domains, rejection of planted faults with witnesses, explicit uncertainty at budget limits, reproducible cold and warm evaluation, unchanged legacy requirements, checked storage and replay, and independent verification of the actual delivered path. Any remaining unsupported combination must be discoverable before use and preserved as a regression case.
