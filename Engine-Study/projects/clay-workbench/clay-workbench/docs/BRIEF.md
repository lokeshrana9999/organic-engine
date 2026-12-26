# Adaptive Clay Workbench

Build a digital clay workbench for cutting a fine groove, raising a ridge and adding shallow stamps on a broad low-resolution ceramic relief. The artist wants sharp local detail without subdividing the entire object. The central question is how to preserve appearance, topology and identity when editing and changing display resolution.

## Construction

Use a coarse curved quad panel, a folded strip with a hidden backside and two nearby disconnected sheets. Assign persistent face and material IDs and a protected boundary. Place strokes in rest coordinates using barycentric anchors and geodesic support. Euclidean distance alone will accidentally affect nearby sheets. Build error indicators from normal variation, measured curvature, projected silhouette deviation and feature wavelength. Compare uniform subdivision, adaptive split with conforming neighbor updates and a frozen fine evaluation grid with a lighter display proxy. Implement at least the uniform reference and one adaptive method.

Refine on bind or stroke commit with a parent map. Keep IDs and topology stable during continuous drags. Propagate marks and region tags through splits, preserve the original border and remove T-junctions. Use an unchanged fine mesh for contact checks. Never average normals or positions across touching surfaces. Roll back a display reduction if it changes a contact classification, branch ordering or silhouette beyond budget.

## Studio and trials

Provide brush radius, strength, falloff, spacing, density budget, two independent display levels and a limit-surface comparison. Show a triangle heatmap, material ancestry under cursor, measured error, and a direct wire-to-clay toggle at identical framing.

- **Groove** — carve a narrow groove crossing a coarse face boundary. Require eight intervals per shortest wavelength and six across a turn. Test whether detail survives two nearby sections and a grazing-light view.
- **Backside** — paint on one fold flank. The hidden side and disconnected sheet must remain unchanged outside declared reach. Check vertex identities and distances.
- **Budget** — compare a 40k-triangle trial and 120k detail trial against a denser uniform reference. Report bidirectional section p95, maximum error and topology failures separately. Target ≤1 pixel silhouette change at a fixed 1440 × 1000 camera. Reject an inadequate level explicitly.
- **Transfer** — accept an independently indexed sleeve with a periodic seam, irregular valences and a protected loop. Stamp across its chart seam, then change the display level, undo and reload. Check continuity and parentage after each operation.

Return refinement, error-estimation and attribute-transfer APIs independent of brushes. Document unsupported input topology, memory spikes and resolution transitions that still require a fresh bind.

## Delivery contract

Build this product in a fresh, self-contained folder. Generate every example, test mesh and transfer fixture locally, including any files used to test imports. Provide everything needed to reproduce the demo from this brief alone. No external assets, uploads or services. Treat dimensions and thresholds as software test targets. Make no safety or manufacturing claims.

Deliver a locally runnable, polished 3D editor, a renderer-independent ES module, an independent Node verification command, JSON examples, a README and RESULTS.md. Include exact setup and launch commands, pinned dependencies and an offline runtime. Keep rendering in Three.js or equivalent and the numerical core usable without a DOM. Give the core a documented build(request, fixture) entry point. Export a versioned JSON snapshot and a loader. Use right-handed coordinates, explicit design units, Float64 xyz positions, Uint32 indexed triangles and persistent material IDs. Serialize typed arrays as ordinary arrays with types declared. Include oriented boundary loops, regions, rest coordinates, anchor IDs and refinement parentage where applicable. Freeze connectivity during an edit. Track new IDs through explicit rebinds.

Provide undo, reset, preset save/reload, held camera, orthographic views, zoom, orbit, a movable triangle section, clean matte-blue and wire views. Keep diagnostics switchable. Show requested and achieved values separately, including units. Preserve the last valid result on failure. Distinguish infeasible, numerical failure and unverified. Never silently clamp, weld contact surfaces, discard hard cases or substitute a favorable view.

## How to demonstrate completion

1. Start with the smallest useful example in this brief. Test the core before polishing the editor. Run the delivered app in a real browser and verify that controls change the displayed mesh, resets restore it and the console stays clear. Inspect the renders. Fix the most important observed defect and record the before/after finding.
2. Independently read exported triangles or reconstructed sections for measurements. A copy of the builder's input values is insufficient. Run the same input at baseline and double linear sampling, plus offset cuts. For each primary scalar sweep 101 values forward and back in the core. Include paired extremes and seeded mixed requests. Distinguish sampled observations from continuous guarantees. Report skipped and unresolved cases.
3. Load the transfer fixture through the public API in a second script without viewer globals or shape-specific branches. Run it after freezing the construction method. Record first failure, fixture, parameters, witness IDs, expected versus observed values and a reproduction command. Keep failed cases in the suite.
4. Report mesh size, cold build time and 300 warm edits with p50, p95 and worst times on the stated hardware. Separate generation, validation, drawing and measured presentation. Label unavailable timings. Include at least one saved preset, a negative fixture and a short review sequence. Stop at this standalone deliverable.

