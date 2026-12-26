# Flower Bud Simulator

Build a botanical animation editor for designing a flower that opens from a compact bud and returns to the same bud. The artist should be able to shorten one petal, curl a neighboring tip and see how the remaining petals make room. The hardest shot is a slow close-up of the last part of closing, with the outer petals enclosing a crowded center.

## Build from a small example

Begin with two finite-thickness petals attached to a rounded flower base. Give each a fixed attachment strip, flexible spine, arched cross sections, a tapered tip, rounded edges and different colors on the two faces in inspection mode. Preserve the base and mark the tip and both margins. Track length, surface area and thickness over time.

Build a default flower with three staggered rings of 5, 7 and 9 petals. The outer petals are 42 mm long, 21 mm wide and 0.5 mm thick. Use shorter, narrower petals toward the center. Expose the ring radii, angular offsets, attachment angles and overlap direction. Draw the intended order where two petals meet. Allow local exceptions and detect conflicting orders in the same area.

## Artist workflow

- Use one opening control from 0 to 100%. Give each ring its own start, duration and easing. Provide pause, scrub, reverse, and a magnified final 10% of travel. Changing a petal count requires an explicit rebuild.
- Support individual length and width from 70–130%, thickness from 0.2–1 mm, side bias, cup, edge roll and tip curl. Allow a single petal to extend past the usual silhouette. Preserve authored dimensions while solving for a pose.
- Fit the petals progressively from their anchored bases. Let them bend and slide where there is room. Keep distinct faces at contact. Preserve the whole petal even when it disappears from view. If a tip becomes trapped, show which neighbors block it and where closing stops.
- Show an exterior view, overhead view, movable cut and a temporary exploded view. Selecting a petal should trace its outline through occlusion. Return to the exact solved pose after inspection.

## Review cases

1. With two petals, establish separate, edge-touching, overlapping in projection and actually crossing examples. Verify the corresponding verdicts against the exported surfaces.
2. For a compact bud, define a small colored target at the center. Test coverage from above and six oblique directions. Independently check for crossings, missing pieces and tip escapes. Report coverage separately from contact.
3. Make one inner petal 20% longer and curl its tip. Follow it through closing and reopening. Require fixed bases, unchanged IDs and a target of less than 3% spine-length drift. Quantify area change and minimum thickness.
4. Enlarge a whole ring until the available space becomes insufficient. Record the earliest conflict. Test a trapped tip between two moving neighbors and check intermediate motion even when the endpoints look clear.
5. Transfer the same opening schedule to a two-ring blossom with broad petals on an oval base. Compare opening and reverse playback at matching settings. Report path dependence and show a reproducible return to the saved starting pose.

Provide a saved flowering sequence and a per-petal report. Treat the motion as an artist-directed geometric approximation. Leave biological growth and material calibration outside scope.

## Delivery contract

Build this product in a fresh, self-contained folder. Generate every example, test mesh and transfer fixture locally, including any files used to test imports. Provide everything needed to reproduce the demo from this brief alone. No external assets, uploads or services. Treat dimensions and thresholds as software test targets. Make no safety or manufacturing claims.

Deliver a locally runnable, polished 3D editor, a renderer-independent ES module, an independent Node verification command, JSON examples, a README and RESULTS.md. Include exact setup and launch commands, pinned dependencies and an offline runtime. Keep rendering in Three.js or equivalent and the numerical core usable without a DOM. Give the core a documented build(request, fixture) entry point. Export a versioned JSON snapshot and a loader. Use right-handed coordinates, explicit design units, Float64 xyz positions, Uint32 indexed triangles and persistent material IDs. Serialize typed arrays as ordinary arrays with types declared. Include oriented boundary loops, regions, rest coordinates, anchor IDs and refinement parentage where applicable. Freeze connectivity during an edit. Track new IDs through explicit rebinds.

Provide undo, reset, preset save/reload, held camera, orthographic views, zoom, orbit, a movable triangle section, clean matte-blue and wire views. Keep diagnostics switchable. Show requested and achieved values separately, including units. Preserve the last valid result on failure. Distinguish infeasible, numerical failure and unverified. Never silently clamp, weld contact surfaces, discard hard cases or substitute a favorable view.

## How to demonstrate completion

1. Start with the smallest useful example in this brief. Test the core before polishing the editor. Run the delivered app in a real browser and verify that controls change the displayed mesh, resets restore it and the console stays clear. Inspect the renders. Fix the most important observed defect and record the before/after finding.
2. Independently read exported triangles or reconstructed sections for measurements. A copy of the builder's input values is insufficient. Run the same input at baseline and double linear sampling, plus offset cuts. For each primary scalar sweep 101 values forward and back in the core. Include paired extremes and seeded mixed requests. Distinguish sampled observations from continuous guarantees. Report skipped and unresolved cases.
3. Load the transfer fixture through the public API in a second script without viewer globals or shape-specific branches. Run it after freezing the construction method. Record first failure, fixture, parameters, witness IDs, expected versus observed values and a reproduction command. Keep failed cases in the suite.
4. Report mesh size, cold build time and 300 warm edits with p50, p95 and worst times on the stated hardware. Separate generation, validation, drawing and measured presentation. Label unavailable timings. Include at least one saved preset, a negative fixture and a short review sequence. Stop at this standalone deliverable.

