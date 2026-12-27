> The owner's planning document of 2026-12-27, word for word. The owner wants all of it completed. [14-surface-capabilities-build.md](14-surface-capabilities-build.md) gives the issues, the order and the corrections, and decides where the two differ. One correction to keep in mind here: `research/11-deformable-surfaces.md` does not exist. The fixtures F01 to F20 are in section 12 of [11-surfaces-and-contact-spec.md](11-surfaces-and-contact-spec.md).

```text
ORGANIC 3D ENGINE
Reusable surface capabilities and validation builds
==================================================

Planning baseline   6524969
Status              Proposed engineering work and acceptance tests
Scope               Generic editable objects authored through the engine MCP

Purpose
-------

An author should be able to open a blank project, describe a flexible object,
edit it, inspect how it moves, and save a reproducible result through the
engine's Model Context Protocol (MCP) interface. Each test build should work
without a separate mesh generator, solver, checker or viewer supplied by the
author. Independent test harnesses may inject defects to check the validator.

Start with a folding pouch. It puts three questions to the engine at once.
Where does the excess material go? Is the opening closed all the way across?
Can the object reopen without losing or crossing material?

This document extends research/11-surfaces-and-contact-spec.md and the
smaller first release described in research/12-surfaces-and-contact-build.md.
The existing fixture inventory F01-F20 in research/11-deformable-surfaces.md
provides smaller numerical cases. The builds below combine those cases.
Proposed tests and targets in this file carry no claim of a completed run.

What already works
------------------

Reuse sheets, tubes, solids, hollow walls, passages, blind pockets, effects,
noise, surface networks, joins, sections, measurements and revision history.
The engine has solvers for strips, packed rings, planar bands over ordered
supports and a solid pressed between parallel planes. It also has named
self-contact, first-contact search and checks for straight-line vertex motion.

The limits matter. Permission to touch can be satisfied while separated.
First contact does not establish a closed seam. A band fitted to guides can
change length when a guide moves. Sharp flush contact can be unresolved.
The current MCP script tool returns supported recipe edits. New geometry and
constraint types therefore need public recipe support.

Engineering packages
====================

E01  Connected editable patches                                      #32
     Give adjacent patches one ordered boundary with stable material IDs.
     Support smooth joins, deliberate creases, periodic seams, branches and
     unequal sampling. Keep attachment loops and selections through edits.
     Test a four-panel cushion and a cylinder with 5 versus 8 edge divisions.
     Refine one panel and bend the assembly. Check shared edge incidence,
     positions and requested tangents. Catch an unwelded coincident edge,
     reversed mapping, missing child and unintended tangent discontinuity.

E02  Folds with thickness                                             #32, #34
     Define a midsurface, wall pairs, thickness by location, attached roots,
     free rims, tapered ends, local bend limits, twist and reverse curl.
     Test a rounded rubber hem, an asymmetric ribbon and a double return.
     Measure both walls throughout the folds, including the last few rows.
     Reject inverted faces, a crushed rim, an unintended crossing and a
     pinched end. Preserve the intended crease where explicitly requested.

E03  Regional contact rules                                           #31
     Express forbidden, permitted and required contact, target clearance,
     minimum width and area, opposed normals and multiple active pairs.
     Apply the same rules to ordinary parts, bands and folded regions of one
     part. Touching points retain distinct material identities.
     Test three stacked sheets, a folded strip and a strap on a roller.
     Lift one required patch, swap a contact partner and push through a
     layer. Report which pair failed, where and by how much. A separated
     permitted pair should pass. The identical required pair should fail.

E04  Seals and leakage                                                #31
     Declare an intended seam or ring, required coverage and two locations
     that must be separated. Check the final geometry independently.
     Report seal width, uncovered regions and either evidence of separation,
     a verified escape path or an unresolved result. Do not add virtual caps.
     Test a straight seam and an annular seat. Open either endpoint, remove
     one ring sector, insert a pinhole and leave a small uniform gap. Check
     that a zero gap at the center alone cannot pass any leaking build.
     A sealed chamber with penetration must still fail the geometry checks.

E05  Material conservation                                            #34, #36
     Store the rest shape, length, area, thickness and volume appropriate
     to the material. Define allowed stretch, compression and slack. Measure
     local strain as well as global totals from the resulting geometry.
     Test a fixed belt around movable rollers and a gathered curtain.
     Move one roller by 3 mm. Account for the change with slack, permitted
     strain or a refusal. Catch a local thinning hidden by swelling elsewhere.
     Use closed-volume measurements for bulk claims. Label section integrals
     as estimates and state which regions they cover.

E06  Folding and route search                                         #34
     Solve for feasible paths around curved and non-coplanar supports.
     Support alternate routes, fixed route order, locks, releases, slack,
     tucking, wrapping and continuous transitions between configurations.
     Thread a ribbon through staggered guides and tuck a flap into a box.
     Compare the same material with a locked route, an unlocked route and
     more storage. Preserve length in each feasible case. Distinguish a
     demonstrated obstruction from a search that exhausted its budget.

E07  Compression and recovery                                         #35, #36
     Allow curved contact, two compliant participants, regional stiffness,
     bulging, multiple loads, maximum compression and unloading. Specify
     the recovery law. Add damping or hysteresis only for declared materials.
     Press a soft block with a ball, then compress two pads of different
     stiffness. Swap stiffnesses. Check displacement on both sides, volume
     limits, contact and recovery. Validate any reported pressure against
     a calibrated reference before treating it as a physical measurement.

E08  Adaptive resolution and mesh quality                             #32, #38
     Refine at tight turns, thin walls, contact edges, tapering ends and
     detailed strokes. Coarsen safely elsewhere. Transfer IDs, selections,
     constraints and wall correspondence. Expose time and triangle budgets.
     Curl a strip into a spiral with tapered ends. Compare automatic sampling
     to a fine reference. Plant a flipped face and a zero-area triangle.
     Require convergence and localized diagnostics. Report insufficient
     resolution when the budget prevents a reliable decision.

E09  Variable passages and pockets                                    #37
     Independently control entrance, depth, path, perimeter, twist, opposing
     wall profiles, local constrictions, terminal shape and wall reserve.
     Build a curved reducer, flattened hose and blind socket. For a straight
     80 mm duct prescribe perimeters of 40, 55, 35, 60 and 40 mm at quarter
     stations. Alter one sector while keeping the requested perimeter.
     Measure actual sections between controls too. Catch hidden caps, a
     second lining, an unintended opening and a wall thinner than allowed.

E10  Local sculpting                                                  #38
     Provide grab, push, pull, inflate, smooth, pinch, crease, flatten and
     twist, with masks, symmetry, falloff, layers, undo and replay. Select
     by distance along material and respect contact constraints.
     Place two sheets 0.2 mm apart. Apply a 5 mm radius brush to one only.
     Repeat with the sheets joined by a distant fold. Verify zero unintended
     edits to the other layer. Roll back a stroke that causes penetration.

E11  Procedural surface detail                                        #38
     Extend existing fields with layered seeded detail, directional variation,
     irregular spacing, regional masks and contact-aware amplitude limits.
     Keep patterns anchored to material through bending and refinement.
     Emboss a periodic sleeve across its seam. Add irregular wrinkles to a
     flexible pad and clamp it. Replay the seed, change it, then restore it.
     Detect double application at the seam and any detail that breaks a seal.

E12  Continuous nonlinear motion                                      #33
     Check the actual trajectory used in playback, including intermediate
     contact, release, wall clearance and required seal coverage. Subdivide
     uncertain intervals and expose the intervals still unresolved.
     Move a triangle over a plate at z(t) = 1 - 8t(1 - t) for t from 0 to 1.
     Both ends are clear. Detect crossings near 0.14645 and 0.85355.
     Compare constant z = 1 and grazing z(t) = (2t - 1)^2. Move two seated
     surfaces together, then add a brief lift to one between identical keys.
     Detect the lost contact. Sampled frames alone cannot certify motion.

E13  Independent validation and diagnostics                           All
     Keep checker code independent of generation and solvers. Check topology,
     orientation, intersections, folds, thickness, clearance, coverage,
     leakage, material changes and boundary motion against final geometry.
     Show failing faces, material IDs, location, value, limit and revision.
     Add contact, gap, thickness and strain maps, leak paths, section
     overlays, rest comparisons and synchronized camera views.
     Pair every valid fixture with a deliberately damaged copy. Inject the
     fault independently and verify the intended measurement actually changed.
     Require the expected diagnostic, including a witness for the defect.

E14  MCP, persistence and export                                      #39
     Expose all operations in versioned recipes and MCP descriptions.
     Extend existing tools where possible. Cover patch creation, binding,
     materials, folds, contact, seals, route solving, cavities, strokes,
     refinement, validation, diagnostics, comparison and export.
     Round-trip editable projects, selections, seeds, constraints, layers,
     controls and clips. Reopen geometry exports and compare scale, axes,
     topology, normals and dimensions. Document format-specific losses.
     Finish an old job after a new edit. Confirm the viewer keeps the new
     revision. Change only the checker version or contact policy and require
     fresh validation. A failed request must never export a stale success.
     Repeat every flagship build on a blank project using MCP alone.

Integrated demonstration builds                                      #40
===============================================================

A. Folding and sealing pouch  |  E01-E08, E12-E14
   Build a continuous pouch with two compliant closing edges, two separately
   adjustable internal flaps and a storage pocket. Allow inspection inside.
   Keep one rest recipe per comparison. Vary one control at a time.

   A1  Short flaps close. Show complete coverage and chamber separation.
   A2  Lengthen just one flap. Show asymmetric folding. Mirror the request.
   A3  Extend both flaps. Show where the extra material is stored.
   A4  Project one flap and wrap its free edge over a rounded shoulder.
   A5  Lock that route across the closing edge. Show the obstruction.
   A6  Unlock the same flap. Find the known feasible return route.
   A7  Reduce storage below a proven capacity bound. Reject closure.
   A8  Restore enough room. Close without changing the material prescription.
   A9  Lift one end, then the other, then make a central slit. Locate each leak.
   A10 Reopen, close and repeat. Compare lengths, wall minima, rest positions,
       contact history and the exact selection after save and reload.

   Inspect both joins, the middle and the tightest bend. Show a closed view,
   an exposed view, a cutaway and the full opening and closing movement.

B. Flexible bellows  |  E01-E03, E05-E08, E12-E14
   Compress asymmetric pleats until neighboring ridges touch, then release.
   Check ordered contact, retained wall thickness and repeatable recovery.
   Overdrive the travel limit. Identify the first invalid fold or obstruction.

C. Soft gasket assembly  |  E03-E08, E11-E14
   Clamp a compliant ring between curved seats. Change stiffness and loading
   side. Measure both participants. Add a small notch and identify the leak
   even when the rest of the ring has excellent contact.

D. Variable-section duct  |  E01, E03, E08-E09, E11-E14
   Bend a tapered duct, flatten one section and rotate another. Compare the
   requested and achieved sections. Test a through passage and a blind end
   separately. Recheck the bore and wall reserve after adding surface detail.

E. Layered flower bud  |  E01-E03, E05-E08, E11-E14
   Give each petal a distinct length, curl and opening order. Open and close
   the bud. Inspect all overlapping layers. Lock a petal across another's
   route and verify the engine reroutes it or explains the obstruction.

F. Sculpted folding fabric  |  E01-E03, E05-E06, E08, E10-E14
   Fold an embossed sheet so two layers nearly touch. Sculpt only the upper
   layer. Unfold, refine, undo, redo and reload. Confirm the mark follows the
   same material and the lower layer keeps its original authoring data.

Shared acceptance procedure
===========================

1. Freeze fixture dimensions, units, material law, expected outcomes, control
   paths, error budgets and seeds before tuning. Use independent references
   for analytic cases. Retain minimized failing recipes.
2. Run coarse, medium and fine meshes on flat and curved supports where
   applicable. Sweep minimum, default, maximum, asymmetric, mirrored and
   mixed settings. Record changes in measurements and verdicts.
3. For suitable fixtures start with 1% maximum inextensible length error,
   3% maximum volume drift for volume-preserving materials and 90% minimum
   retained thickness in protected regions. Tighten for analytic cases.
   Define per-fixture seal width, clearance and convergence limits. These
   are proposed engineering targets, not universal material properties.
4. Sample at least 21 poses in each direction and add samples around contact
   events. Check intervals separately. Repeat load and release cycles.
5. Record pass, demonstrated failure or unresolved for each requirement.
   Treat unresolved as insufficient evidence. A known feasible fixture that
   cannot be solved remains a failed capability test. A planted defect must
   be detected for the intended reason.
6. Capture matched front, side, rear, oblique, cutaway and diagnostic views.
   Review movement, pinching, visible seams, unnatural flattening, abrupt
   tapers and control usability separately from numerical acceptance.
7. Save, restart, reopen and compare the editor, headless build and exported
   model. Record revision, checker version, command, exit code, counts,
   skips, hardware, build time, solve time, validation time and memory use.
8. Run existing checker, carrier, solver, recipe, motion, MCP, history and
   locked-shape regression tests. Investigate every changed baseline.

Recommended sequence
====================

Run a blank-project MCP smoke test first. Record what can already be built.
Develop independent checks and public MCP support with every package.

1. Connected patches, thick folds and local refinement. Prove a rolled hem.
2. Contact rules and chamber verification. Prove a short sealed pouch.
3. Conservation and routing. Complete the pouch obstruction and wrap cases.
4. Coupled compression. Demonstrate the gasket, bellows and layered bud.
5. Variable passages. Demonstrate the curved duct and blind socket.
6. Local sculpting and detail. Demonstrate the folded fabric.
7. Certify nonlinear motion and repeat all six builds through MCP, including
   replay, negative tests, export and independent visual review.

Keep the demonstration recipes separate from the engine implementation.
A working demonstration should be reproducible from the public interface.
```
