# Soft Material Compression Studio

Build a 3D design bench for comparing how soft samples change shape under a press. A product designer wants to see where material moves when a pad is squeezed, how a side wall redirects the bulge and whether the sample recovers when the press is lifted. Make it easy to compare two samples under the same motion.

## Start with a controlled sample

Use a rounded 80 × 50 × 30 mm gel block on a rigid base, with 6 mm corner radii and a movable flat upper plate. Give the sample a closed, consistently oriented surface. Add a visible grid of permanent dots and marked sections at quarter, half and three-quarter length. Record the initial volume from the actual mesh.

First test a simple rectangular block with a known volume and uniform height reduction. For a volume-preserving calibration, expand both free horizontal dimensions by the same factor. Use this case to check the measurements. Then implement localized compression so the material near a small press can move differently from the distant corners.

## Designer workflow

- Adjust compression from 0–50% of initial height, plate tilt from −15° to 15°, lateral position, contact width, corner softness and sideways spread preference. Provide a broad plate, a narrow rounded bar and an offset circular pad.
- Add independent side stops. Allow one side to be blocked while the other remains free. Show where bulges develop and how far each tracked dot moves. Allow the designer to pin the bottom or let it slide on the support.
- Offer a volume-preserving mode and a deliberately compressible mode with a visible target volume. Apply corrections only where movement is permitted. Preserve the base, contact boundaries and positive thickness. Report insufficient space when a target cannot fit.
- Show rest and current outlines, synchronized cross sections, a displacement map, contact patches and a load/release scrubber. Label colors as displacement or geometric strain estimates. Keep force and pressure claims out of the interface.

## Review cases

1. Compress the rectangular calibration block by 25%. Measure height and the two horizontal expansion factors. Compare signed mesh volume with an independent integration of section areas. Target less than 1% disagreement at refined resolution.
2. Press the rounded block at its center to 30% compression. Target less than 1% volume drift in preserving mode. Plot the bulge on all four sides. Repeat off-center and verify the displacement pattern moves with the press.
3. Add a left stop. Check that material redistributes into available space without penetrating the stop. Close every side and request a volume larger than the remaining enclosure. Reject the impossible case with a numeric bound.
4. Force a hidden pinch under a tilted narrow bar. Check for inverted faces, self-crossings, lost thickness and contact with the support. Include a damaged mesh with a missing triangle that must fail volume validation.
5. Release the press and compare all marked points to rest. Target a maximum residual of 0.1 mm in reversible mode. Transfer to a pear-shaped sample of uneven thickness with the same press motion and compare the section plots.

Export a measurement table for each pose and a replayable comparison. Document limitations of the deformation model. This is an interactive approximation without calibrated material data.

## Delivery contract

Build this product in a fresh, self-contained folder. Generate every example, test mesh and transfer fixture locally, including any files used to test imports. Provide everything needed to reproduce the demo from this brief alone. No external assets, uploads or services. Treat dimensions and thresholds as software test targets. Make no safety or manufacturing claims.

Deliver a locally runnable, polished 3D editor, a renderer-independent ES module, an independent Node verification command, JSON examples, a README and RESULTS.md. Include exact setup and launch commands, pinned dependencies and an offline runtime. Keep rendering in Three.js or equivalent and the numerical core usable without a DOM. Give the core a documented build(request, fixture) entry point. Export a versioned JSON snapshot and a loader. Use right-handed coordinates, explicit design units, Float64 xyz positions, Uint32 indexed triangles and persistent material IDs. Serialize typed arrays as ordinary arrays with types declared. Include oriented boundary loops, regions, rest coordinates, anchor IDs and refinement parentage where applicable. Freeze connectivity during an edit. Track new IDs through explicit rebinds.

Provide undo, reset, preset save/reload, held camera, orthographic views, zoom, orbit, a movable triangle section, clean matte-blue and wire views. Keep diagnostics switchable. Show requested and achieved values separately, including units. Preserve the last valid result on failure. Distinguish infeasible, numerical failure and unverified. Never silently clamp, weld contact surfaces, discard hard cases or substitute a favorable view.

## How to demonstrate completion

1. Start with the smallest useful example in this brief. Test the core before polishing the editor. Run the delivered app in a real browser and verify that controls change the displayed mesh, resets restore it and the console stays clear. Inspect the renders. Fix the most important observed defect and record the before/after finding.
2. Independently read exported triangles or reconstructed sections for measurements. A copy of the builder's input values is insufficient. Run the same input at baseline and double linear sampling, plus offset cuts. For each primary scalar sweep 101 values forward and back in the core. Include paired extremes and seeded mixed requests. Distinguish sampled observations from continuous guarantees. Report skipped and unresolved cases.
3. Load the transfer fixture through the public API in a second script without viewer globals or shape-specific branches. Run it after freezing the construction method. Record first failure, fixture, parameters, witness IDs, expected versus observed values and a reproduction command. Keep failed cases in the suite.
4. Report mesh size, cold build time and 300 warm edits with p50, p95 and worst times on the stated hardware. Separate generation, validation, drawing and measured presentation. Label unavailable timings. Include at least one saved preset, a negative fixture and a short review sequence. Stop at this standalone deliverable.

