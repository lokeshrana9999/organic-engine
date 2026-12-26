# Independent verifier

```
node verify/cli.mjs <snapshot.json> [...more] [--pairs] [--coverage] [--sections N]
                    [--compare other.json] [--strict] [--quiet] [--json out.json]
node --test tests/verify.test.mjs
```
`--help` lists every option. Exit code: **0** the claimed status matches the triangles and the mesh is clean, **1** disagreement or defect, **2** unreadable input (or a fault in the verifier itself).

## What is independent
Nothing here imports `src/` (a test enforces it). All geometry is measured from the exported positions and indices with separately written code. From the snapshot's descriptors it takes only ids, blocks, vertex lists, face regions and materials. The request supplies the "asked" column, the clearance, the expected petal ids and the opening. Lengths and widths the snapshot states about itself are compared with the measured ones (`CLAIMED_VALUE`), as are its `CROSSING` messages.

## What is measured
- **Topology**: every directed edge once and matched by its opposite, one vertex fan, one component, outward volume, no index outside the petal's block, blocks that tile the buffers, boundary loops that follow mesh edges, all requested petals and regions present.
- **Pairs**: `crossing`, else `overlapping-in-projection`, else `edge-touching`, else `separate`; exact smallest distance with witnesses. View direction: mean of the two outer-face normals, or vertical when they oppose each other. The shared view area counts every layer of a petal that curls over itself, so it is an upper bound.
- **Crossing**: strict triangle test. Pairs in exact contact are also probed with points just inside each skin, which finds overlaps that have no transversal triangles (coincident faces, a petal swallowed whole).
- **Length**: polyline through inner/outer spine midpoints plus the tip rim. **Area**: triangle sum; "mid" is the mean of both skins. **Thickness**: ray through the sheet, and distance to the opposite skin ("near"). A crease makes the sheet thinner than its nominal thickness; "fold deg" is the sharpest turn between neighbouring skin triangles.
- **Sections**: vertical planes through the axis, horizontal planes, and all of them moved by half a cell. Loops are rebuilt from cut edges; crossing or nested loops of two petals are overlaps.
- **Tip escape**: an inner tip is outside when it lies outside the convex hull of the outermost ring. Useful for a closed bud; expected in an open flower. Never a defect by itself.
- **Coverage**: parallel rays from a horizontal target disc, from above and six oblique directions. Default target: radius 1.5 mm, just above the base, 45 degrees. Use `--target`, `--target-radius`, `--elevation` to change it. It never affects the exit code.
- **Compare**: `repeat` (same request and opening: vertices within 1e-9 mm), `pose-change` (strips and base must not move), `refinement` (length, area, distances, verdicts).

## Judging the claim
`ok` needs no crossing, no self-crossing and no base contact outside the strip. `infeasible` is confirmed by a crossing, a self-crossing, or a gap below the requested clearance. If the message cites a displacement budget that triangles cannot show, the result is the warning `UNCONFIRMED_LIMIT`. Warnings (also `BELOW_CLEARANCE`, and `THIN` below 80% of the asked thickness) fail only with `--strict`.

## Tolerances (`tolerances.mjs`)
| value | meaning |
|---|---|
| 1e-7 mm | both triangles must pass this far through each other's plane and share a longer segment to count as crossing |
| 1e-6 mm | exact contact, which triggers the inside probe; also the depth a probe needs |
| 0.02 mm | a pair this close is labelled in contact (`--touch`); the distance is always printed |
| 0.05 mm2 | shared silhouette that counts as overlap in projection |
| 1e-9 mm | allowed movement of strips, base and repeated poses |
| 3% | spine length against rest and against the request |
| 0.5% / 2% | length / area change still counted as converged at double resolution |

## Limits
- One snapshot is one pose: a clean result says nothing about the motion between poses.
- Inside probes and coverage are sampled, sections cover only the listed planes, and section overlap area is integrated on 400 lines. The triangle crossing and distance tests cover every triangle pair, in double precision without exact arithmetic.
- Crossing depth is an estimate from the vertices of crossing triangles; a thin plate cut between vertices can read 0.
- Self-crossing skips triangles that share an edge; sharp folds there are reported as `FOLDED`.
