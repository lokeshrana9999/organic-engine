# Experiments 3 and 4: the checker

Commit 879e8260 plus uncommitted changes in `src/check`, `test/check`, `test/library`. Machine: i7-11800H, Node 24.19.0. Other programs ran at the same time, so times vary. "Before" is the checker as committed, run from a copy. All counts come from the named runs. The first half was written up after the runs, not during them.

## Result

| Mark | Limit | Measured | Met |
|---|---|---|---|
| Leaf on a branch | resting | resting (`check.test.ts`, solved leaf) | yes |
| Planted 0.05 mm penetration | fault | fault (same test) | yes |
| Gasket fixtures keep their verdict | 41 of 41 | 37 of 41 | **no** |
| False passes in the fault library | 0 | 0 | yes |
| Crossing sleeves 0.5, 0.8, 1.1, 1.4 | refused | all refused | yes |
| Sleeve 0.3 | kept | kept | yes |
| Self-crossing gate, 40,000 triangles, 20 warm runs | 200 ms | worst mesh: median 126.6 ms, worst 156.8 ms | yes |
| Good sweep builds refused | at most 1% | 5 of 966 (0.52%) | yes |

## Gasket fixtures (`test/library/gasket.ts`, `study.test.ts`)

Scale: 10 mm per unit. The study also judges whether a seam is tight; the checker does not. So "fault" must not be accepted, "open" and "closed" must be accepted (closed: also found resting), "unresolved" must not be called broken, and for a motion must stay unresolved. Items read: topology, self-crossing, penetration.

The four that differ:

| Fixture | Study | Checker | Why |
|---|---|---|---|
| hairpin-hinge | closed | refused | The contract has no hinge. The mesh is that of hairpin-inverted; only the declaration differs. |
| middle-pinhole | open | unresolved | Open sheets. Depth cannot be measured against them. |
| motion-undeclared-nonlinear | unresolved | accepted | The contract says motion between frames is straight; the checker cannot be told otherwise. |
| motion-bounded-too-loose | unresolved | accepted | The same. |

First run: 37 of 41 as well, but with hairpin-inverted **accepted**, a false pass: a declared contact also excused two triangles with a common edge folded flat onto each other. Fixed in `crossings.ts`; hairpin-hinge is refused since. In between I tried a finer split into parts (36 of 41) and dropped it: it left the contacts of the closed hairpin undecided.

The two motions are the same frames as a straight motion that is clear. Whoever makes a clip must put frames close enough together, or the contract needs a bound on the deviation.

## Clay sweep (`test/library/sweep.ts`)

The roadmap says 962 good builds. The sweep's own requests give **966 ok and 324 refused by the solver** (1290 in all), as its shipped `results/sweep.json` says. 554 different requests give 543 different meshes.

The 5 refused (strength 42 and 43, forward and back, and mixed 110) really cross: 566, 664 and 1074 pairs of triangles pass through each other by the exact test. The other 961 are valid in every item. Builds were made in memory, not saved; the results are in the scratchpad.

## Self-crossing gate (`node test/library/timing.ts`)

| Mesh, 40,000 triangles | Median ms | Worst ms |
|---|---|---|
| wavy stem | 71.5 | 86.6 |
| groove on a pair of sheets | 126.6 | 156.8 |
| sleeve 0.3 | 96.4 | 110.9 |
| sleeve 1.4 | 105.4 | 124.9 |

Before, on a busy machine, the pair of sheets took 178.2 (worst 243.2). Back to back on a quieter one: 138.3 (169.8) before, 125.3 (147.8) after. So the change gives about 10%, and other programs matter more. The new tree (`tree.ts`) gives the same nodes and pairs as the vendored one; a test compares them.

## Fourth review

Contacts and motion:

| Finding | Before | After |
|---|---|---|
| Thorn through a leaf of two skins (`third.ts`) | 284 accepted | 0 |
| Flake in a leaf, with a pad (`contacts.ts` C3) | 14 accepted | 0 |
| Thorn out of a tapering rim (C4) | 22 accepted | 0 |
| Random plate with a pad (`more.ts` C6) | 24 accepted, 3 without the pad | 3 accepted, the same 3 as without: depth 0.0135 to 0.0169 mm, inside the 0.02 mm mark |
| Contact with a body of several parts | internal error | judged |

Joins:

| Finding | Before | After |
|---|---|---|
| One row past the crease, turned rings (`fourth.ts`) | 78 accepted | 0 of 432 |
| Random creased joins (`more.ts` J3) | 465 of 1500 accepted | 2 of 1500 (seeds 310, 1299) |
| Step that goes on, stepped corner, zigzag (`joins.ts`) | accepted | 0 |

Those two are creases of 10 and 14.2 degrees by construction, on twisted rings. The mesh does not show them: the triangles on both sides of the ring meet at 2.2 degrees all the way round (`ring.ts` in the scratchpad, computed without the checker). The checker judges the mesh, so it is right to pass them.

Creases on exactly smooth fillets, 0.3 to 1 local radius (510 saved irregular meshes, edges 0.12 to 0.5 of the fillet radius):

| | Called creased | Open | Certified |
|---|---|---|---|
| Smooth, edge 0.12, 0.17, 0.35: before | 60 of 306 | 211 | 35 |
| Smooth, same meshes: after | 0 | 237 | 69 |
| Smooth, all 510: after | 5 | 436 | 69 |
| 8 degree crease, all 510: after | 416 | 94 | 0 |

- No creased mesh was certified. The price: 94 of 510 with 8 degrees are now "unresolved" instead of "crease". Both refuse.
- 5 smooth meshes are still called creased, 4 of them at an edge of half the fillet radius. Finding 10 is reduced, not gone.
- Certified at edge 0.12: easy forks 32 of 36, forks 20 of 33, leaf bases 0 of 33.
- Right-angled fillets in regular rows (`flare.ts`, 32 each): certified 32 at 12 rows, 22 at 8, 11 at 6, 0 at 4. Called creased: 0 at 2 to 16 rows, 8 at one row.

**What the join method must deliver:** rows square to the seam, at least 12 per right angle. Irregular meshes of a fillet are mostly refused as unresolved.

How it decides now: a patch may not convict where it turns more than 30 degrees; a reading at the other end of the edge or at the next rows that says smooth leaves it open; and outside calm surfaces and grids at least 9 creased edges must hang together. A few single edges far off the seam's way, where a part claims its own shape and nothing speaks against it, are not reported: `joinItem` asks for 3 in a chain. That is a judgement, tested only by the cases above.

`test/check/fourth-review.test.ts` holds each finding beside an honest twin. On the old checker 8 of its 9 tests fail; the ninth (a bar cut along its edge) guards a mistake I made on the way.

## Test runs

Commit 879e8260 with uncommitted changes; the last edit of `src/check` is before the last full run.

| Command | Exit | Run | Failed |
|---|---|---|---|
| `node --test "test/check/*.test.ts" "test/library/*.test.ts"`, before any change | 0 | 399 | 0 |
| the same, final | not recorded (output piped); the runner reports 0 failed | 453 | 0 |
| `npm run -s typecheck`, final | 0 | | |
| `node test/library/timing.ts` | not recorded | | |
| `node test/library/sweep.ts <folder> i/14`, 14 shards | not recorded | 785 requests | |

The final full run took 517 s. `fourth-review.test.ts` and `irregular.test.ts` take most of it.

## Fifth review (Linux cloud container, 4 cores, Node 24.24.0)

Two agents that did not build the checker looked for false passes and false refusals. Their scripts are not kept; five of the meshes are in `test/check/fifth-review.json`.

- Contacts, crossings and motion: no false pass in about 2,260 cases.
- Joins: systemic false passes. 298 of 40,654 cases aimed at weak spots, 12 of 144,278 broad ones. A patch fitted over fine rows beside coarse ones took the crease for curvature, and `beside` read the diagonals of turned rings as the next row.
- Repair in `crease.ts` and `join.ts`: a fit that reads smooth is held against the rows beside it, a certain crease can no longer be certified by the other reading, and `beside` prefers edges that truly run alongside.

| Set | Before | After |
|---|---|---|
| Targeted creased joins accepted | 298 | 30 |
| Smooth joins, capped columns, 202 judged: certified | 103 | 111 |
| The same: called creased | 11 | 10 |
| Smooth joins, stretched columns, 243 with a verdict (260 before): certified | 66 | 68 |
| The same: called creased | 17 | 10 |

A rule that no single edge may convict on a coarse mesh was tried and dropped: it left real 8 degree creases undecided in the library.

| Command | Exit | Run | Failed |
|---|---|---|---|
| `node --test test/check/check.test.ts test/check/[h-z]*.test.ts test/check/interval.test.ts` | 0 | 104 | 0 |
| `node --test test/check/f*.test.ts test/library/*.test.ts` | 0 | 351 | 0 |
| `node --test test/check/crossings.test.ts` | 0 | 3 | 0 |
| `node --test test/join/join.test.ts test/joint/*.test.ts` | 0 | 33 | 0 |
| `node test/joint/run.ts src/join/index.ts manifoldJoin` | 0 | every mark met | |

Run on 7a3ec22 plus this change.


The two smooth sets were run again on the finished repair at the end of Phase B: 111 of 202 and 68 of 243 certified, 10 called creased in each.

**Several joins on one part.** The first whole plant showed a fault no fixture had: every blended triangle of a stem was judged with each of its joins, so a smooth blend read as creased against a join further up. Each triangle now belongs to the join it is nearest to. A reviewer who did not build it spoiled 116 blends beside other joins and found no false pass due to the change; 8 spoiled meshes that passed both with and without the extra joins were not looked into. Test: `test/check/many-joins.test.ts`.
