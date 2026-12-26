# Botanical Surface Sculptor

Build a 3D sculpting tool for a botanical illustrator. The artist wants to create a smooth leaf, add a branching network of veins, and shape a few areas by hand. The key demonstration is widening one side of the blade and curling its tip while the same small details stay attached to the same places. The artist can also turn every pattern off.

## Start with a leaf

Generate a blade 100 mm long and 46 mm wide with a curved midrib, a slightly cupped section and a narrow stem. Mark the base, tip, midrib and both margins. Give each point a permanent address along the midrib and across its half of the blade. Show ten colored landmarks that can be followed through edits. Keep the two sides independently editable.

Start with one tapered raised vein on a flat patch. Check its width and height from cuts across it. Then bend the patch, build the full leaf and add branches. Store the branch network as paths with stable IDs, parents and widths. Use smoothly blended junctions so intersecting veins do not produce spikes. Terminate branches before the margin unless a path explicitly reaches it.

## Artist workflow

- Let the artist independently adjust blade width, left and right fullness, cupping, tip curl and edge waviness. Show a smooth comparison leaf at the same angle.
- Provide a reorderable stack with branching veins, broad undulations, fine grain and hand-painted raised or recessed strokes. Support masks, fade at margins, solo, mute, duplicate and per-layer seeds. Give each effect an editable direction, extent and strength. A plain surface is a valid saved result.
- Begin with seven side veins per half, a 40° branch angle, 0.45 mm relief and 1.6 mm base width. Allow 0–18 side veins, 15–75° angles, 0–1.5 mm height and 0–100% spacing variation. Preserve unaffected branch IDs when one branch is edited. Let the user lock either physical spacing or the number of motifs when resizing.
- Show the base surface, true displaced geometry and optional shading detail separately. Major forms must survive unlit section views and mesh export. Mark areas where fine detail exceeds available sampling. Block a folded or inverted result and highlight the contributing layers.

## Review cases

1. On the flat patch, recover the single vein's peak and half-height width within 2% of the specified profile at three cuts away from its ends. Check the smooth baseline with all layers muted.
2. Paint one half, double the opposite half's width, curl the tip and undo. Verify landmark attachment and zero displacement outside the mask including the protected stem. Changing grain seed must leave the main paths unchanged.
3. Compare a sparse leaf, a strongly veined leaf and an irregular rippled one. Show a junction in grazing light and section. Measure the largest height overshoot relative to the declared blend rule.
4. Deliberately undersample the smallest feature and create excessive displacement on a tight bend. Show a diagnostic for each failure. Do not pass either through smoothing alone.
5. Transfer the saved stack to an independently sampled asymmetric heart-shaped leaf with a recessed base. Require explicit landmark correspondence, identify any ambiguous regions and report any clipped motifs.

Export the reusable layer recipe separately from the evaluated mesh. Document which details are geometry and which appear only during shading. Keep the scope to surface design, without simulating plant growth.

## Delivery contract

Build this product in a fresh, self-contained folder. Generate every example, test mesh and transfer fixture locally, including any files used to test imports. Provide everything needed to reproduce the demo from this brief alone. No external assets, uploads or services. Treat dimensions and thresholds as software test targets. Make no safety or manufacturing claims.

Deliver a locally runnable, polished 3D editor, a renderer-independent ES module, an independent Node verification command, JSON examples, a README and RESULTS.md. Include exact setup and launch commands, pinned dependencies and an offline runtime. Keep rendering in Three.js or equivalent and the numerical core usable without a DOM. Give the core a documented build(request, fixture) entry point. Export a versioned JSON snapshot and a loader. Use right-handed coordinates, explicit design units, Float64 xyz positions, Uint32 indexed triangles and persistent material IDs. Serialize typed arrays as ordinary arrays with types declared. Include oriented boundary loops, regions, rest coordinates, anchor IDs and refinement parentage where applicable. Freeze connectivity during an edit. Track new IDs through explicit rebinds.

Provide undo, reset, preset save/reload, held camera, orthographic views, zoom, orbit, a movable triangle section, clean matte-blue and wire views. Keep diagnostics switchable. Show requested and achieved values separately, including units. Preserve the last valid result on failure. Distinguish infeasible, numerical failure and unverified. Never silently clamp, weld contact surfaces, discard hard cases or substitute a favorable view.

## How to demonstrate completion

1. Start with the smallest useful example in this brief. Test the core before polishing the editor. Run the delivered app in a real browser and verify that controls change the displayed mesh, resets restore it and the console stays clear. Inspect the renders. Fix the most important observed defect and record the before/after finding.
2. Independently read exported triangles or reconstructed sections for measurements. A copy of the builder's input values is insufficient. Run the same input at baseline and double linear sampling, plus offset cuts. For each primary scalar sweep 101 values forward and back in the core. Include paired extremes and seeded mixed requests. Distinguish sampled observations from continuous guarantees. Report skipped and unresolved cases.
3. Load the transfer fixture through the public API in a second script without viewer globals or shape-specific branches. Run it after freezing the construction method. Record first failure, fixture, parameters, witness IDs, expected versus observed values and a reproduction command. Keep failed cases in the suite.
4. Report mesh size, cold build time and 300 warm edits with p50, p95 and worst times on the stated hardware. Separate generation, validation, drawing and measured presentation. Label unavailable timings. Include at least one saved preset, a negative fixture and a short review sequence. Stop at this standalone deliverable.

