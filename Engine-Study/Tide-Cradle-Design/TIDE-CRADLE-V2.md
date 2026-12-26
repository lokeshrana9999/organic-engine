# Tide Cradle V2 • The Returning Tide
**Design and evaluation brief for Claude Opus 5.6**  
Standalone interactive botanical sculpture · Design proposal · All V2 tolerances are proposed engineering targets

## 1. The experience

Build one living seed sculpture in a local 3D editor. Let an artist shape it, walk it through poses, inspect its interior and see exactly why a difficult pose can or cannot work. Its signature is a single pale-edged leaf that uncoils from a compact seed, travels over the left shoulder, wraps around the supporting root, releases, and returns to storage. The seed closes over it. A viewer should be able to follow that same material through every step.

The seed protects a flower and collects moisture in a deep curved well. Its supporting roots are also its legs. They bend, splay and bear weight. The flower grows directly in the thick bridge between the roots. Its two long attachment banks are part of that bridge. When one foot lifts, the bridge flexes, the attachments move relative to one another, the well bends and the nested leaves redistribute. Hold active opening fixed during this test.

**The objective is one interacting system.** A combined demo must show a painted vein changing the clearance needed to close, a spread pose changing the route of a wrapped leaf, and a sculpted inner wall remaining identifiable after reopening. Separate viewers for the eight source projects cannot demonstrate those interactions.

### First minute of review

1. Open **Sheltered** in matte clay. Turn on the moving cut. Trace the white-edged returning leaf inside the packed ranks. The well is continuous underneath.
2. Scrub through **Release** to **Left wrap**. Orbit behind the root. Follow the free edge from its anchor around the back to the visible tip beneath the arch.
3. Lock deployment. Drag the right pad out, forward and up. The left pad broadens. The low bridge shears. Compare the two shoulder markers in the frame of the bridge. Show the local change remaining after global rotation is removed.
4. Switch between smooth, seed 17 and seed 42 at the same pose. Drag one wall profile and a clay crease. Recut the same section. The well, route and contacts recompute.
5. Return to neutral, unwrap, fold and close. Pin the leaf across the seam and try again. The viewer should now identify a blocked closure, show the conflicting triangles and preserve the previous valid pose.

### Visual plates

Read the five PNGs beside this file. They are illustrations of intent. They do not establish mesh continuity, dimensions, leaf counts, pressure, physical accuracy or valid motion. Follow the written constraints when they disagree with an illustration.

- [01 • Returning leaf and silhouette](01-returning-tide.png)
- [02 • Deep moisture chamber](02-chamber.png)
- [03 • Material retention and closure](03-packing.png)
- [04 • Stance and deployment](04-motion.png)
- [05 • Independent surface zones](05-relief.png)

## 2. Shape and material identity

Work in millimeters, right-handed with +Z up and +X toward screen right in the front camera at negative Y. Left always means the model's negative-X side. Show a side badge when orbiting. The neutral study is about 240 mm tall with pad centers 210 mm apart. The bridge center is about 132 mm high. These establish scale, not solver constraints. Keep the seed low, the arch substantial and the sole outlines soft. No mechanical pivots, visible tubes, detached pedestal or intervening stem.

Use a midnight-indigo outer skin with sparse cornflower relief, powder-blue inner ranks, porcelain margins, a tiny saffron germ and a deep petrol well. Preserve broad smooth fields. Color should help track identity. Also provide a single matte-blue material so silhouette, shadow and cross-section carry the design on their own.

| ID | Form and allowed behavior |
|---|---|
| S-L, S-R | Two thick opposing shelter leaves. Their tapered meeting strips extend from the front hood to the rear return. The closing strip bends gently off center. The surfaces remain independently addressable in contact. |
| S-H | A smaller hood that protects the front taper and overlaps the shoulders. It must clear the seam before deployment and settle without masking a leak. |
| I-1, I-2 | A narrow tapered lance and a broader pleated fan with independent bases along the left bank. |
| I-3, I-4 | A scalloped cup and a smooth, shallow scoop on the right bank. They differ in edge contour and resting curvature. |
| I-5 | A short rolled leaf at the rear return. Its free margin remains distinct in section. |
| R-1 | A single long pale-edged flexible ribbon, anchored on the inside left. Its tapered free end exits over its own shoulder. Mirror the complete recipe to test right wrap. |
| G-1 | Small stationary germ attached to the bridge, excluded from the count of nine leaves. It cannot substitute for an internal plug. |

Save each leaf's rest length, width distribution, thickness samples, front and back IDs, attachment coordinate, margin landmarks and storage order. Use real paired surfaces with rounded returns. Give R-1 sufficient material for the measured route including its free exit and minimum bend radius. First solve the fully extended route, then estimate the folded storage volume including gaps. Increase available storage or reduce wrap angle explicitly when incompatible. Never make the leaf disappear, change length to fit, collapse it to zero thickness or pass its tip through a closed loop.

**How to interpret the artwork.** Plate 01 sets the overall silhouette and the path around the root. Plate 02 sets the depth and sideward bend. Plate 03 crops the crown to explain packing, so its lower blue area depicts only a local section of the well. Plate 04 is a pose storyboard, with some shortened or simplified leaf tips. Plate 05 isolates a wall sample. Do not build alternate geometry for those views. A visible stalk, disconnected chamber, changed number of leaves or shortened tip must be corrected in the working model.

### Chamber specification

One entrance through the bed of the seed, a bending waist and a rounded blind pocket wholly inside the thick left bridge shoulder. No branches, no route through the leg pads. The outer closure is above the entrance. Test the **internal** path from just below the packed ranks to the last full station before the cap. A closed exterior and an internally patent well can coexist. No water flow or pressure simulation is required.

Start with 105 mm centerline length. The following diameters are full spans in local parallel-transported frames. They are an initial recipe subject to feasibility checks. Use smooth interpolation and inspect intermediate cuts.

| Arc fraction | Width × height, mm | Shape and default surface |
|---|---|---|
| 0.00 | 42 × 24 | Broad entry joined to the bed, smooth rim |
| 0.20 | 38 × 23 | One gently advancing wall with tapered longitudinal flutes |
| 0.45 | 27 × 19 | Narrowing bend, small dimple patch on the opposite wall |
| 0.70 | 34 × 24 | Reverse the wall bias, shallow branching veins on one bank |
| 0.90 | 39 × 29 | Rounded expansion with unmarked satin walls |
| 1.00 | Closed cap | Smooth end patch with distributed vertices, exempt from the clearance bore |

Independently control centerline length, entry size, twist, perimeter, aspect and four wall offsets at each full section. A locked perimeter rescales the requested profile after offsets. Show achieved spans. Prevent reversed loops, wall crossings and shell breakthroughs. A 12 mm diameter swept probe is the proposed minimum from 0.00 to 0.90 in the baseline poses. A handful of clear section centers cannot prove the whole path is open. Check the swept envelope against actual wall triangles, including raised details. Show the first bottleneck.

## 3. Where to start in the eight projects

The source root is `projects/<folder>/<package>/` in the existing research workspace. The package has the same name as the folder except that the duct and gasket packages omit the trailing `-v1`. Locate the actual package.json if the archives were extracted differently. Paths below start inside that package. Use the source, tests and examples as engineering references. Inspect each package's unit conventions, winding and axis before importing anything. Work on copies. Do not run arbitrary install hooks from reference packages. Record reused functions, adaptations and replacements in REUSE.md, including one test that would fail without each contribution.

| Source folder and entry points | Responsibility in Tide Cradle | Necessary adaptation and proof |
|---|---|---|
| `flower-bud-simulator` · `src/core/fit.js` solveRings, `field.js`, `mesh.js` thicken | Finite petal thickness, anchored growth, contact order and packing | Its ring arrangement cannot stand in for the paired banks. Reuse thickness and spacing logic on longitudinal sections with two tapered ends. Keep every petal measurable beneath the closed covers. |
| `leaf-curling-studio` · `core/spine.js` solveRoute, `core/measure.js` solveLifts | Independent left and right unfurling, bending and return over each shoulder | Replace the built-in branch with a query against the posed shoulder AND its neighbors. Test the inner edge, outer edge and thickness. Trace an attached ribbon around the outer crest and back. |
| `duct-routing-studio-v1` · `core/curve.js` makeSpline, transportStep, `core/section.js` scaleTo | One continuous, curved, variable-section water chamber | Give each section opposing spline walls and rounded turns. Recheck perimeter after edits. No change of branch count, no tube through a root, no single-point end cap. |
| `socket-designer` · `src/core/correspondence.js` matchLoops, `bind.js`, `shape.js`, `generate.js` | Continuous chamber entrance and a controlled transition into the moving saddle | Bind clean loops before adaptive subdivision. Retain the pose-relative frame of the held boundary. Prove passage continuity, including after asymmetric lift. |
| `soft-material-compression-studio` · `core/deform.js` createMap, `flow.js` | Local bulge and recovery in thick, solid pads and seed cushions | Operate on closed bulk proxies only. Never send a hollow reservoir, thin veil or whole seed through the bulk routine. Measure compression, shifted volume and recovery independently. |
| `botanical-surface-sculptor` · `src/core/restmap.js`, `layers.js`, `veins.js` | Surface addresses, branching veins and separately editable chamber zones | Add periodic circumferential addressing. Compute conservative local relief envelopes before packing. Disable all relief without losing major forms. |
| `clay-workbench` · `src/core/support.js` distanceField, `refine.js` refineAdaptive, `transfer.js` | Surface-distance brushes, local resolution and persistent edits | Keep pressure strokes off adjacent folded surfaces. Preserve contact triangles as an independent reference. Reject self-crossing strokes. Do not smooth a joined mesh through an importer that shifts its landmarks. |
| `gasket-closure-bench-v1` · `src/inspect/index.js` inspect, `interval.js` | Whole-scene checks independent of the individual builders | Define allowed resting pairs separately from the exact seam. Test both ends, forbidden intersections, leaks and intermediate motion. A positive gap remains open. |

### Research evidence behind the order

The earlier studies recorded **12,087** crossings for 0.20 mm of relief added after solving a closed flower and **zero** in the matched clearance-budgeted case. A constant allowance at 0.45 mm increased the bud radius by about 27%. Use local envelopes and compare against both baselines. Previous clay trials accepted 14–957 crossings in four strong grooves. Joining before detailing passed a case where the opposite order reported a blocked passage. These were results on other fixtures, never promises for this design.

Evidence in the research workspace includes `experiments/out/e1-relief-on-bud.json`, `clay-selfcross.json` and `e9-order.json` in the same directory, and the reports ALGORITHM-INVENTORY, COMPATIBILITY-REPORT, UNIFIED-ARCHITECTURE and EXPERIMENT-ROADMAP. Use those studies to select regressions. If the workspace is absent, implement against the behavioral tests here and mark any unverified source reuse explicitly.

## 4. Motion is the ninth component

The existing projects do not establish a coupled walking model. Implement a bounded, quasi-static pose study first. Expose the approximation and its limitations. Dynamic balance and material calibration are separate research questions.

### From controls to local deformation

1. Place two hidden rotation centers at fixed positions in a common body frame. Keep rest pivot spacing fixed throughout abduction. Support root spread, flexion and forward or backward swing independently. Solve a short bend chain from each pivot to a rounded pad. Never slide the two centers apart to fake rotation.
2. Fit the moving feet to a ground plane. Use a contact patch for a planted pad and allow toe-off and lift. Solve body translation and roll for reach. Show support patches and an estimated center of load. Report an unsupported pose explicitly or use a visible virtual support mode. A suspended art pose is not a balanced gait.
3. Drive a low-resolution deformation cage through both roots and the bridge. Constrain each pad and distributed root attachment, preserve rest lengths where appropriate, resist inversion and compress the solid support cushions. Fit the surface to the deformed cage with smooth spatial weights. Measure local volume and strain. If using a pose proxy in place of a force solve, identify the inputs driving it.
4. Re-evaluate all bank attachment strips, the entrance frame and the chamber path from their material anchors. Propagate motion into the shoulder with a smooth falloff. Avoid a floating flower translated as a rigid unit. Refit chamber sections under wall and shell thickness constraints.
5. Recompute all leaf routes against the deformed scene. Where packed leaves press against the cushions, return contact corrections into the bulk and re-evaluate attachments until residuals converge. If using one-way coupling for a milestone, label it partial. Enforce a deterministic iteration cap and report the largest residual, pair and station.
6. Compare world-space and body-relative motion. Plot three distances between paired bank markers, two diagonal lengths, relative bank normals, footprint area and minimum chamber diameter. Fit and subtract the best rigid transform on the shoulder landmarks. A rigidly attached flower should fail the local deformation test.

### Stance library

The numbers below are proposed starting inputs. Positive spread is outward on each side. Use a nominal 150 mm pivot-to-pad distance and adjust body height for ground reach. Loading is an artist-directed share, not measured force. Keep the active leaf commands fixed when moving across a row of the comparison grid.

| Preset | Requested left / right | Predicted response to verify |
|---|---|---|
| Narrow | 3° / 3° outward, both pads planted | Inner roots approach, the bridge rises, folds crowd and seam pressure proxies increase. Report actual contact. |
| Rest | 15° / 15° outward, 50/50 load | Record all landmark and storage baselines. |
| Wide | 38° / 38° outward, both planted | A lower arch with greater transverse separation, flatter central bed and reoriented attachment normals. |
| Right lift | 18° / 30°, right swing +24°, flex 35°, right clearance 30 mm | Left sole broadens, opposite side rises, central fold density shifts diagonally. The well bends without disconnecting. |
| Left lift | Mirrored right lift and mirrored recipe | After reflection compare corresponding points, contact events and achieved ranges. Do not expect mirror symmetry from an unmirrored asymmetric plant. |
| Stride | +20° / −20° swing at 15° spread, then reverse | Detect actual shear of the bridge, changing wrap clearance and return to baseline. |
| Load only | Same planted positions, left share 0.25 → 0.75 | Isolate the effect of compression from rotation. Declared load proxy must have a visible, measurable effect. |

Start with individual controls, then combine them. Keep a closed, half-deployed and wrapped recipe for each of narrow, wide and right lift. Use the same camera and root scale for all nine cells. Report any unsolved cell in place. Never swap in a different geometry seed, reduce leaf length or unlock deployment to make the grid look complete.

## 5. Opening, storage and surface detail

**Two independent layers of control.** The artist specifies rest morphology and active deployment. Stance and contacts generate passive shape change. Preserve both sets of values in the saved state. Allow a per-leaf override to expose one side while its neighbor remains sheltered.

| Deployment | Expected behavior |
|---|---|
| 0.00 | Continuous exterior contact from front taper to rear return. All nine leaves retained. The folded ribbon is stored above the protected entrance volume. |
| 0.15 | Hood lifts, opposed edges separate locally and release the first free margin. No sudden mesh switch. |
| 0.40 | Inner ranks begin to separate in their defined order. Vary left and right exposure independently. |
| 0.65 | The long leaf clears the left crest, with both sides of its edge visible in a rotating cut. |
| 1.00 | The underside follows the left root, turns behind it and returns toward the front with a free tip under the bridge. Keep the right shoulder compact. |

On reversal, the tip clears the bridge, unwinds and passes back over its own crest before the outer seam can close. Guide the ribbon into alternating smooth folds with measured bend radii. Do not assume the reverse path is collision-free. If the full journey is impossible, show the last valid position and the missing length, space or bend allowance where known. A wrap is established by continuous material tracking, a turning tangent and positive measured exterior travel past the crest. A longer straight protrusion fails this test.

### Controls required in the editor

- **Pose** — left and right spread 0–45°, flexion 0–65°, swing ±35°, lift request 0–50 mm, load share 0–1, pin each pad independently, mirror, lock deployment and restore pose. Resolve conflicts by showing which constraint failed.
- **Banks and leaves** — active opening 0–1, separate side bias, hood delay, shoulder fullness and attachment depth. Pick a leaf to adjust length and width 0.7–1.3×, thickness, edge return, side roll, tip curl, wrap angle 0–300°, and overlap priority. Keep growth edits separate from a pose change. An explicit rebind records the new rest dimensions.
- **Well** — centerline 75–135 mm, two bend handles, entry width, five station editors, twist, circumference lock, aspect 1–2.4, independent wall offsets and terminal fullness. Let the user lock the entrance and adjust a deep station without disturbing that loop.
- **Surface** — select each zone independently. Modes include smooth, broad irregular undulation, branching veins, grooves, offset dimples and optional flutes. Expose strength 0–0.45 mm, direction, wavelength, width, spacing variation, blend width, mask, seed and smoothing. Preserve a smooth tangent at fades. Ribbing is never mandatory. Include a local hand brush with radius, falloff, raise, recess, smooth, undo and protected areas.
- **Inspection** — front, overhead, rear, underside, grazing and fixed section views. Provide a transverse section across the banks, a curved longitudinal chamber cut and a movable section perpendicular to its path. Isolate any leaf without changing the solver. Show real section outlines, selectable failure witnesses, a length ruler and contact colors with a legend. Hide diagnostic overlays by default.

Use a clear visual hierarchy: generous 3D viewport, compact control groups, a persistent requested/achieved readout and named saved comparisons. Support pointer dragging and typed numeric input. A clean reset must reproduce the preset, including seeds and camera. Enable offline JSON save and reload.

### Deterministic variation

Key procedural randomness by recipe seed, part, region, layer and persistent feature ID. Changing one zone must leave the others unchanged outside the blend band. Sample in material coordinates with physical distance for widths, respecting the circumferential seam. Keep large-scale wall shape independent of added relief. Establish three matched examples:

- **Smooth** — all displacement zero, same macro folds and chamber controls.
- **Seed 17** — upper left elongated flutes, right dimple patch, sparse branching lines past the bend, smooth terminus.
- **Seed 42** — same gross well with an irregular alternate pattern. Include a second comparison changing only the center-zone seed for an isolation test.

Plot actual height over the unornamented surface at fixed addresses. A normal map may add micrograin, but cannot count toward the shaped features. Preserve persistent brush anchors when a leaf rolls or the viewing mesh changes density.

## 6. Architecture and execution order

Use independent solvers connected by stable surface addresses and one contact interface. Keep construction geometry, validation geometry and the optional display proxy distinct. The displayed result must be traceable to a solved revision. Aim for a renderer-independent TypeScript or JavaScript core, an offline Three.js viewer and independent Node tests. Preserve module boundaries if another stack is clearly better.

| Contract | Minimum contents |
|---|---|
| Recipe | Version, units, recipes for nine leaves, chamber stations, layer seeds, strokes, pose, active commands, locks and fidelity. Store rest values separately from solved values. |
| Surface | Stable part and chart IDs, periodic axes, local material coordinates, evaluation point, normal, tangents, thickness, material class and protected region. Keep point identity separate from material type. |
| Obstacle | Closest point and normal, signed clearance or sided distance for open sheets, neighborhood restrictions, local approximation error, revision number and witness triangle. Compound queries consider all neighbors. |
| Detail | Height and slope at an address, plus a conservative maximum in a region. Combine masks and peaks without assuming ridges never coincide. |
| Snapshot | Right-handed millimeters, Float64 positions, Uint32 triangles, oriented loops, part and point IDs, paired sides, contact policy, rest coordinates, anchors, parent maps, pose and recipe hash. |
| Verdict | Requested and achieved values, observed residuals, witness IDs, check scope and one of valid, invalid input, infeasible, numerical failure or unverified. A failed edit leaves the previous geometry clearly marked stale. |

### Evaluation on every committed edit

1. Validate the recipe, solve the rest paths and section loops, allocate space for the well and the folded ranks, and establish stable material coordinates. Cache immutable rest data.
2. Compute local detail clearance for each potentially contacting patch. Include both opposing amplitudes, finite thickness and sampling error. For an already embossed solid being pressed, materialize embossing before pressing it and avoid counting the same displacement twice.
3. Fit the chamber and bridge junction on clean loops using ordered correspondence, consistent winding and tangent falloff. Use one connected entrance. A contact pair retains distinct faces. A permanent join needs real shared topology.
4. Pose the roots, deform the bridge, update the map of the well and solve the nested leaves with the whole obstacle set. Start each search from the nearest feasible continuation state. Record differences for a cold start at the same input. Freeze topology during drag.
5. Apply final detailed surfaces at material addresses, refine locally, reconstruct edge returns and transfer tags. Check world-space shape after refinement. If relief exposes a missed conflict, increase the local bound and retry within a declared cap. Silent smoothing, clipping and hiding are forbidden.
6. Independently reconstruct measurements from the exported triangles. Check bulk self-intersections, thin-sheet folds, true contacts and the accessible path. Include distant parts of the same leaf. Recheck the finished render mesh against the validation mesh.
7. Inspect the path between poses. Linear interpolation certification applies only to the actual linear segments drawn. For nonlinear movement bound deviation, subdivide, or mark intervals unverified. A clear sequence of sampled frames proves only those frames.
8. Publish checks only for the matching revision. Cancel obsolete work. Distinguish a fast preview, a checked pose and a verified interval in the viewport. On infeasibility show the first conflicting region and which lock could be relaxed. On loss of convergence show numerical failure.

### Closure policy

Define a contact strip with two named ends on the shelter leaves. Keep two distinct ordered vertex sets, one per material. At seal, fit both to the same contact surface over a finite band. Verify contiguous coverage and opposed normals independently, including the ends. Outside this strip classify permissible resting contact, separation, forbidden crossing and unresolved coincidence separately. Never globally relax tolerance to make a seam pass.

Run an outside-to-interior path test with side boundaries capped only at declared test limits. Use a refined spatial test around the strip and both ends, including shifted samples. If a narrow channel remains ambiguous, return unverified. Display a seam coverage plot and allow clicking its first defect. A visually dark line is insufficient evidence.

## 7. Build order and decision points

Keep every completed stage runnable. Preserve failing fixtures even after a fix. Continue through all stages when their dependencies pass. Where a criterion fails, fix it or record a specific blocker and continue independent work. Never declare integration complete merely because the component editors launch.

| Stage | Smallest demonstrator | Decision before expanding |
|---|---|---|
| A • Contact | Two soft shelter banks, two finite inner strips including R-1, both taper ends and a protected placeholder for the entrance. Smooth clay, two simple supporting roots. | Close over both strips, release, wrap the left side and reverse. Detect deliberate obstructions at two mesh densities. |
| B • Pose | Independent root rotation, flexion, pad contact and supported weight transfer. Compare to a deliberately rigid attachment. | Locked deployment changes local surface distances, fold spacing and root contact. Avoid joint separation or shell inversion. |
| C • Well | One five-station curved path with a rounded cap and joined rim. Can be prototyped separately during A. | Depth and wall controls remain independent. Repeat the swept probe while posed. Reject the concealed blockage fixture. |
| D • Full pack | All nine leaves with IDs, tapered edges, stored route, full release and reversed asymmetric wrap. | Every leaf survives every accepted pose. Show both exterior views and matching cuts. |
| E • Surface | Regional seeds, local allowance, brushes, refinements and seam-safe transfer. | Real relief survives pose changes. Added detail cannot break a previously accepted seal without a visible refusal. |
| F • Playback | Interactive controls, nine-cell grid, saved presets, diagnostic views and interval checks. | Run the entire matrix and failures below. Record unresolved motion separately from verified static poses. |

## 8. Acceptance sheet

These are proposed engineering tests for the default study. State achieved values with units and the actual resolution. If a target is unreachable, leave it failed and explain the geometric or performance cost of reaching it.

| Test | Required evidence |
|---|---|
| Material retention | All nine IDs before and after closure. Target R-1 centerline drift ≤0.5% versus authored length, each inner leaf proxy volume within 3% and local thickness at least 90% of its rest value outside the authored taper. Report minima per leaf. |
| Complete closure | Full front-to-rear strip including both ends, positive contact area over the middle half, opposing normal dot ≤−0.95, no open leak route and no forbidden crossings. A near-contact preset must remain classified open. |
| Independent movement | With active controls fixed, report local landmark distances and shear. At least two nonadjacent marker pairs change beyond 5× measurement noise and 1% of rest separation between narrow and wide. Compare a mirrored lift and a rigid negative control. Report pad penetration and any external support. |
| Chamber and join | Five measured profiles plus intermediate cuts, locked perimeters within 1%, 12 mm swept clearance to the last full section, no unintended branches, join angle ≤5°, held points within 0.01 mm of their posed targets, one manifold fan per joined vertex. |
| Surface fidelity | Zero relief matches smooth geometry at shared addresses. Seed replay exact for layer parameters. Seed changes stay within selected masks. Test a 0.20 mm and 0.45 mm raised pattern. Target ≤10% increase in closed crown radius versus smooth at matching pose. Report unachievable regions. |
| Refinement | Baseline and doubled linear sampling plus shifted cuts. Require the same contact verdict, seam endpoints and region IDs. Target five edge intervals across each retained vein. Report high-resolution triangle count and approximation error at a 1440 × 1000 comparison camera. |
| Pose grid | 21 deployment samples including endpoints × 3 stances × 2 travel directions × 2 densities = 252 evaluations for the primary recipe. Repeat the nine display cells with smooth and two patterned recipes. Keep separate counts for requested, attained, rejected and unresolved. |
| Continuity | Sweep root spread, forward swing, flexion and load independently, then in combination during return. Inspect every interval designated as verified. Include a planted crossing between clean endpoints. Report continuous coverage separately from sample count. |
| Reversibility | Return to original recipe from wrap and asymmetric lift. Target ≤0.1 mm maximum discrepancy at unchanged landmarks on the unloaded reference pose. Record intended path dependence explicitly. |
| Usability | Run 300 warm edits, report p50, p95 and worst for generation, checking and rendering separately. Target 33 ms preview where feasible. Run expensive certification off the UI thread. Measure peak memory and full verification duration on named hardware. |

### Negative tests that must survive as fixtures

- Pin R-1 across the sealing strip and request closure. Identify the trapped band. Unpin, retract and reseal successfully.
- Add a known hairline gap smaller than the displayed measurement tolerance at one end. Then add a separate 0.05 mm penetration. The former is open and the latter a fault. Both must fail exact closure.
- Request packing above the available volume, insert a hidden lid in the chamber and bend the wall into the probe. Record three distinct failures. Only call an input impossible when there is evidence for that conclusion.
- Keep the flower rigidly attached while posing the legs. The local strain test must detect this shortcut even if the silhouette looks convincing.
- Apply a strong groove across a high-curvature fold and deliberately under-resolve one raised vein. Detect the crossing or inadequate resolution. Confirm the hidden neighboring leaf remains untouched.
- Present a hollow chamber to the bulk solver. Require an explicit domain rejection. Place the free edge near a second shoulder where a one-obstacle solver would miss it.
- Reload a valid snapshot, issue a bad request, and check that no old green verdict remains attached to the rejected settings.

## 9. Deliverables and review

Deliver a local application and an independent verification command with exact setup steps, pinned dependencies, versioned example recipes, mesh snapshots and a short recorded comparison sequence. Include a project manifest, README, REUSE.md, RESULTS.md, machine-readable test summaries and saved failure cases. Do not modify the source examples or integrate this into another application.

Capture actual browser output at a fixed scale. Include the nine-cell pose grid, full wrap front and rear, tracking color on R-1 during five return phases, two cuts through the taper ends and one through the center, the longitudinal well, three matched regional seeds, and a blocked closure with witnesses. Provide comparable wire and matte views. Run a real browser, exercise controls and inspect the resulting screenshots. Record and correct the most consequential discrepancy.

**Review questions.** Can a viewer trace the same long leaf from storage to exterior and back? Does a lifted root change the local flower rather than just moving it through space? Are the internal and external views cuts through the same solved object? Does the application admit when a request fails? Answer each using a reproduction path and evidence. Separate measured outcomes, visual interpretation and remaining assumptions. This is a geometric art study with no biological, hydraulic or mechanical calibration claim.
