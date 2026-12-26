# Socket Designer

Build a CAD workbench for fitting a pipe socket into a formed sheet-metal panel. A designer selects a mounting hole and a tube, then builds a smooth adapter through a constrained installation envelope. The result must stay open through the connection while allowing the panel to flex. A true multi-branch manifold is outside the first deliverable.

## Construction

Start with a curved panel carrying a tagged aperture and pinned perimeter. Load the tube from a separate fixture. Work in the aperture plane, verify winding, fit an ordered correspondence from designated seam markers and handle unequal counts. Compare arc-length correspondence with a monotone distortion-minimizing match. Freeze the selected map at bind. Where counts differ, construct transition loops with controlled edge redirection and identify extraordinary vertices. Keep them outside the tightest curvature. Preserve original immutable IDs or publish an explicit parent map. Avoid duplicate faces, T-junctions, coincident rings and three-sheet edges.

Join with a shared loop and compatible tangents. Remove the designated panel interior exactly once if supplied as a removable lid. Preserve a nearby blind dimple. The tube returns its required envelope and allowable incoming tangent. The panel owns aperture position and scale. Include a blend length and adjustable response profile that transmits panel displacement into the tube and falls to zero by a declared downstream ring.

## Product workflow and trials

Let the user edit width, length, side bias, tilt, adapter radius, blend region and independently held downstream station. Provide section planes on both sides, an edge-flow overlay, curvature combs, boundary loop counts and a connectivity probe. Show actual tangents, signed area, sharpest unintended turn, smallest triangle quality and held-ring drift.

- Round fixture with matching counts. Require one fan per vertex, consistent orientation, two faces per interior edge, zero internal seam cracks, and exactly the expected unjoined boundaries. Verify a continuous route through the socket by connected sections.
- Oblique fixture with 47 and 64 samples and shifted seam. Preserve monotonicity and verify both directions of travel. Require nominal dimension drift ≤1%, exact pinned IDs and a declared smooth-join angle target of 5° or less on a refined surface.
- Inject a hidden internal lid, flipped loop, mismatched units and impossibly short adapter. Reject or explicitly repair before solving. Show why a watertight-looking exterior alone fails.
- Transfer to a locally generated tube with a tilted oval mounting ring and an offset, fixed outlet. Write it as a fixture in this folder, then import it through the public API.

Report a single-lining surface separately from a solid-wall socket. No fabrication strength or pressure claims.

## Delivery contract

Build this product in a fresh, self-contained folder. Generate every example, test mesh and transfer fixture locally, including any files used to test imports. Provide everything needed to reproduce the demo from this brief alone. No external assets, uploads or services. Treat dimensions and thresholds as software test targets. Make no safety or manufacturing claims.

Deliver a locally runnable, polished 3D editor, a renderer-independent ES module, an independent Node verification command, JSON examples, a README and RESULTS.md. Include exact setup and launch commands, pinned dependencies and an offline runtime. Keep rendering in Three.js or equivalent and the numerical core usable without a DOM. Give the core a documented build(request, fixture) entry point. Export a versioned JSON snapshot and a loader. Use right-handed coordinates, explicit design units, Float64 xyz positions, Uint32 indexed triangles and persistent material IDs. Serialize typed arrays as ordinary arrays with types declared. Include oriented boundary loops, regions, rest coordinates, anchor IDs and refinement parentage where applicable. Freeze connectivity during an edit. Track new IDs through explicit rebinds.

Provide undo, reset, preset save/reload, held camera, orthographic views, zoom, orbit, a movable triangle section, clean matte-blue and wire views. Keep diagnostics switchable. Show requested and achieved values separately, including units. Preserve the last valid result on failure. Distinguish infeasible, numerical failure and unverified. Never silently clamp, weld contact surfaces, discard hard cases or substitute a favorable view.

## How to demonstrate completion

1. Start with the smallest useful example in this brief. Test the core before polishing the editor. Run the delivered app in a real browser and verify that controls change the displayed mesh, resets restore it and the console stays clear. Inspect the renders. Fix the most important observed defect and record the before/after finding.
2. Independently read exported triangles or reconstructed sections for measurements. A copy of the builder's input values is insufficient. Run the same input at baseline and double linear sampling, plus offset cuts. For each primary scalar sweep 101 values forward and back in the core. Include paired extremes and seeded mixed requests. Distinguish sampled observations from continuous guarantees. Report skipped and unresolved cases.
3. Load the transfer fixture through the public API in a second script without viewer globals or shape-specific branches. Run it after freezing the construction method. Record first failure, fixture, parameters, witness IDs, expected versus observed values and a reproduction command. Keep failed cases in the suite.
4. Report mesh size, cold build time and 300 warm edits with p50, p95 and worst times on the stated hardware. Separate generation, validation, drawing and measured presentation. Label unavailable timings. Include at least one saved preset, a negative fixture and a short review sequence. Stop at this standalone deliverable.

