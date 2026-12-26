# Gasket Closure Bench

Build a desktop inspection tool for a split mechanical gasket in a curved access cover. A technician needs to distinguish a true closed contact strip from a visually convincing hairline gap, and locate a leak route near either end. Deliver a simple generator and a genuinely independent inspector usable on outside meshes. Prioritize the inspector.

## Construction

Create two rounded compliant profiles facing one another, joined into a frame at both ends. Mark the intended contact band, protected border and forbidden pairs. Drive approach by a single control, plus independent skew, taper, crown and lateral offset. Use flat and 20° curved fixtures of reference half-width D = .5. A contact pose must enforce common contact positions with independent material identities. A weld or a small positive gap cannot demonstrate contact.

Build the observer independently from exported triangles, allowed region pairs and the declared seal span. Recompute triangle adjacency and material neighborhoods. Include opposing sides of one folded strip and adjacent-face inversions. Use spatial acceleration, robust predicates and tolerance-aware handling of tangency, coplanarity and near-parallel faces. Report separate outcomes for separated, allowed contact, crossing, invalid coincidence and unresolved. Distinguish intended overlap of opposing contact regions from accidental duplication with the same orientation.

For exact mode check contact surface coverage along the entire seam, both endpoints, positive area over the middle half and opposing normal dot ≤−.95. Use 1e-5 D for measurement uncertainty. Include a known positive sub-tolerance gap to show why that uncertainty alone cannot classify exact contact. Add a bounded path test between declared inside and outside regions with side boundaries sealed. Refine the test and report unresolved thin channels. A clearance plot alone cannot establish a sealed path.

## Studio and fault library

Show an unwrapped seam map colored by event class, coverage, largest interruption, first failing station, selectable triangle witnesses and an inset magnifier. Include inspection without the generator.

- Provide analytic fixtures for separation, first point contact, finite strip contact, penetration, a hairpin, a detached loop, a false bridge, a thin endpoint leak and duplicate faces. Specify expected outcomes before detection.
- Check linear motion for vertex-face and edge-edge collisions. Include clear endpoints with an intermediate crossing. Bound nonlinear path deviation or label that interval unresolved. Split at onset and release. Never infer continuous safety from a sequence of clear frames.
- Change scale by 100×, reverse face enumeration, perturb cuts, and compare equal and unequal opposing tessellation. Transfer to an independently generated curved gasket with a narrow corner defect.
- Require all known verdicts, with zero false passes. Tabulate false alarms and unresolved intervals. Report numerical failures separately from impossible geometry.

No pressure, fluid-tightness or hardware certification. Export a standalone inspect(snapshot, policy) function plus interval inspection with explicit motion assumptions.

## Delivery contract

Build this product in a fresh, self-contained folder. Generate every example, test mesh and transfer fixture locally, including any files used to test imports. Provide everything needed to reproduce the demo from this brief alone. No external assets, uploads or services. Treat dimensions and thresholds as software test targets. Make no safety or manufacturing claims.

Deliver a locally runnable, polished 3D editor, a renderer-independent ES module, an independent Node verification command, JSON examples, a README and RESULTS.md. Include exact setup and launch commands, pinned dependencies and an offline runtime. Keep rendering in Three.js or equivalent and the numerical core usable without a DOM. Give the core a documented build(request, fixture) entry point. Export a versioned JSON snapshot and a loader. Use right-handed coordinates, explicit design units, Float64 xyz positions, Uint32 indexed triangles and persistent material IDs. Serialize typed arrays as ordinary arrays with types declared. Include oriented boundary loops, regions, rest coordinates, anchor IDs and refinement parentage where applicable. Freeze connectivity during an edit. Track new IDs through explicit rebinds.

Provide undo, reset, preset save/reload, held camera, orthographic views, zoom, orbit, a movable triangle section, clean matte-blue and wire views. Keep diagnostics switchable. Show requested and achieved values separately, including units. Preserve the last valid result on failure. Distinguish infeasible, numerical failure and unverified. Never silently clamp, weld contact surfaces, discard hard cases or substitute a favorable view.

## How to demonstrate completion

1. Start with the smallest useful example in this brief. Test the core before polishing the editor. Run the delivered app in a real browser and verify that controls change the displayed mesh, resets restore it and the console stays clear. Inspect the renders. Fix the most important observed defect and record the before/after finding.
2. Independently read exported triangles or reconstructed sections for measurements. A copy of the builder's input values is insufficient. Run the same input at baseline and double linear sampling, plus offset cuts. For each primary scalar sweep 101 values forward and back in the core. Include paired extremes and seeded mixed requests. Distinguish sampled observations from continuous guarantees. Report skipped and unresolved cases.
3. Load the transfer fixture through the public API in a second script without viewer globals or shape-specific branches. Run it after freezing the construction method. Record first failure, fixture, parameters, witness IDs, expected versus observed values and a reproduction command. Keep failed cases in the suite.
4. Report mesh size, cold build time and 300 warm edits with p50, p95 and worst times on the stated hardware. Separate generation, validation, drawing and measured presentation. Label unavailable timings. Include at least one saved preset, a negative fixture and a short review sequence. Stop at this standalone deliverable.

