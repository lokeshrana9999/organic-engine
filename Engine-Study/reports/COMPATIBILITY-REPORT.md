# Compatibility report

Concrete conflicts between the eight products, what each costs, and how to test a fix. Evidence labels are defined in IMPLEMENTATION-AUDIT.md. "Tried" means I ran the adapter; "Proposed" means I did not.

## 1. Quick table of conventions

| Product | Units | Up axis | Mesh field for triangles | Wall model | IDs |
|---|---|---|---|---|---|
| Botanical | mm | +Z upper face | `indices` | Open sheet | `anchorIds` from `(u,v)` |
| Clay | du | +Y | `indices` | Open sheets | integer anchor and face IDs |
| Duct | du | none fixed; examples use +Z | `indices` | Open tube, optional cover | `materialIds` per **vertex** |
| Bud | mm | +Z | `indices` | Closed solids | petal IDs and vertex blocks |
| Gasket | du | seam on X, closing on Y | `arrays.indices.data` | Closed solids | `anchorIds`, `triangleIds` |
| Leaf | mm | +Y | `indices` | Closed solid | `materialIds` per **vertex** |
| Socket | mm | tube hangs along -Z | `triangles` | Open lining, optional solid | `vertexIds` |
| Soft | mm | +Z | `indices` | Closed solid on z = 0 | `materialIds` per **vertex** |

**Trap.** `materialIds` means "which point is this" in duct, leaf and soft, but "what is it made of" per triangle in botanical and gasket. A shared format must split the two words.

**Trap.** Position formats differ: botanical, bud, clay, gasket and soft wrap typed arrays in different ways; socket uses plain arrays with a separate type list. No snapshot from one product loads in another [C].

## 2. Conflicts and fixes

| # | Conflict | Evidence | Adaptation | Cost | Test of the fix |
|---|---|---|---|---|---|
| 1 | Relief against contact clearance | 12,087 crossings at 0.2 mm (`e1`) | Add relief height to the clearance before solving. **Tried** | Bud 27% wider at 0.45 mm | 0 crossings at 0, 30 and 100% opening |
| 2 | Relief against a resting surface | 0.353 mm into the branch (`e2`) | Add relief to the contact-side offset. **Tried** | 0.9 mm less spare length at wrap 120° | Clearance at least 0. Measured +0.097 mm |
| 3 | Two faceted surfaces that touch | 162 false crossings on a straight duct (`e7b`) | 0.02 mm facet margin. **Tried** | A gap too small to see | 0 crossings; gap at most 0.05 mm |
| 4 | Flattened duct as a leaf branch | 0.95 mm deep as an oval (`e7b`) | Let the leaf use any object with `foot`, `clearance`, frames. **Proposed** | Medium: route solver also needs curvature | Penetration at most 0.02 mm at aspect 1.4 and 2.4 |
| 5 | Smooth limit surface moves imported points | 0.0207 du on a duct (`e4`) | Solve for a control mesh whose limit hits the data. **Tried**, 12 passes | Small; the surface between points still differs by 0.0067 du | Vertex error under 1e-5 du, rim under 1e-9 |
| 6 | Soft map on thin or hollow bodies | Tube wall 3.0 to 1.82 mm, status `ok` (`e3`) | Refuse when wall thickness is small beside height. **Proposed** | Small | Tube refused; block, pear and receptacle still accepted |
| 7 | Adaptive mesh against ring structure | False `PASSAGE_BLOCKED` (`e9`) | Apply relief after the join. **Tried** | Needs an address on every vertex | Amplitude unchanged; held vertices bit-identical |
| 8 | Leaf address on a tube | 0.558 mm seam jump (`e11`) | Mark a direction as periodic and build noise and masks to match. **Proposed** | Small for veins, medium for noise | Jump under 1e-9 with margin fade off |
| 9 | Clay's evaluation grid | 5,120 faces at level 5 pass the 4 million limit (`e9`) | Lower `evalLevel`, or use a coarser base. **Tried**, level 3 | Coarser contact check | Build returns `ok` |
| 10 | Clay accepts self-crossing | 957 crossings, `ok` (`clay-selfcross`) | Botanical-style bend test plus the gasket inspector. Inspector half **tried** | About 0.1 s at 20k triangles | All four crossing cases refused; strength 0.3 still accepted |
| 11 | Exact contact against resting contact | 252 false faults (`e6`) | New class "resting", with declared pair, side and tolerance. **Proposed** | Medium; must not weaken exact seals | Valid leaf reads "resting"; 0.05 mm penetration still reads "fault" |
| 12 | Duct as socket tube | Facing and envelope refused first (`e5`) | Flip facing, scale units, stations by centroid distance, larger box. **Tried** | About 25 lines | Held drift exactly 0 |
| 13 | Coarse carrier, fine detail | 2.09 mm spacing for 1.6 mm veins (`e12`); petal relief invisible (`e10`) | Refine by address where detail needs it, after the solve. **Proposed**; I used a cubic upsample instead | Up to 450,000 triangles for a flower at 4 times | Five edges across each vein, as botanical requires |
| 14 | Solvers do not know each other's obstacles | 921 crossings, leaf `ok` (`e10c`) | Shared obstacle list plus a final scene check. Check **tried** | One inspection per commit | Shifted leaf is refused |

## 3. My own mistakes that show real traps

- **Mirrored axes.** My first duct adapter was a reflection, not a rotation. Socket caught it as `WINDING_FLIPPED`. Adapters need a determinant check.
- **Wrong direction of "retention".** Comparing pressed relief with an unpressed flat block gave ratios of 1.7. A regression against the relief height was needed.
- **Unplanned frame twist.** Off-plane duct handles made 299 of 300 requests `unsupported`.

## 4. Performance budget

Measured p50, idle machine [O], unless marked.

| Stage | Time |
|---|---|
| Duct edit | 7 ms |
| Leaf pose | 7 ms |
| Socket edit | 17 ms |
| Bud pose | 82 ms |
| Scene check, 41,664 triangles (closed flower, petals only) | about 225 ms, one run |
| Certified motion, whole flower | 8 to 10 s |
| Adding relief on a refined flower | not timed |

Dragging can stay interactive if a frame runs only the edited carrier. Scene checks belong on release, and certified motion in the background.
