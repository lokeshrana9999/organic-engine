# Joint test (plan D12, D13, step 5)

Started 2026-12-26 on commit 879e826 plus the uncommitted files of this task. Every number below comes from a run named next to it. Results of join methods are appended under "Methods".

## Marks

One method, both joints, both densities. All marks must be met in all four cases. `test/joint/judge.ts` decides; the checker (`src/check`) gives the verdicts and `test/joint/measure.ts` measures crease, band and addresses a second time on the exact shapes.

| Mark | Limit | Checker | Second measurement |
|---|---|---|---|
| self-crossing | 0 | item self-crossing passes | none |
| same-hash | 1 hash in 10 runs, each on freshly built shapes | none | hash of the mesh bytes |
| address | at least 95% of each part, outside the band | item address passes | area of the exact part more than one radius from the crossing curve that is still there and whose address leads back |
| crease | at most 5 degrees | no join-crease and no join-unresolved | mesh cut square to each changed edge, facet directions carried on to the edge from both sides |
| band | at most one local radius | no blend-too-wide | furthest changed point from the curve where the exact shapes cross |
| one-surface | one closed surface, no edge on more than two faces | item topology passes | shells, open edges and crowded edges counted |
| checker | report valid as a whole | all items | none |

Readings of the plan that this makes:

- The second band and address figures count from where the exact shapes cross, not from the seam the mesh declares. Moving the seam or the labels does not change them.
- The second crease reading comes with a noise figure: 0.6 times the largest turn between neighbouring facets nearby. Only a reading that stays over 5 degrees after taking the noise off counts against a method. Between the two the checker decides, and it does not pass what it cannot resolve. The tables show the reading and, in brackets, what is certain.
- Changing the input or throwing fails every mark.

## Fixtures

`test/joint/fixtures.ts`. Curve figures: `crossingOf` on the exact shapes, fine meshes of 0.3 mm.

| Joint | Shapes | Declared radius, mm | Mean radius of the crossing, mm | Length of the crossing, mm | Sharpest angle between the exact surfaces | Edges, mm |
|---|---|---|---|---|---|---|
| y-fork | stem, radius 4.2 to 2.6, leaning left; branch, radius 2.3 to 1.5, leaving right | 2.2 | 2.715 | 17.67 | 135.08 degrees | 0.9 and 0.45 |
| leaf-base | stem, radius 3.2 to 2.8; leaf 0.6 mm thick, slanted, no stalk | 1.1 | 1.273 | 9.91 | 123.40 degrees | 0.6 and 0.3 |

All four parts are valid on their own at both densities, and each pair crosses in one closed curve (`joint.test.ts`).

## Can the judge be trusted?

Run: `node --test test/joint/joint.test.ts test/joint/render.test.ts`, exit 0, 20 tests, 0 failed.

- It can say yes. A thick and a thin stem on one axis have an answer that can be written down (`known.ts`, `answer`). It meets every mark at both densities: band 0.399 by the second measurement and 0.52 by the checker, crease at most 5.17 read, 0.21 certain, checker at most 4.99.
- Each mark can say no. The same answer with one thing spoilt fails the mark meant for it: too wide a blend, a result that changes from run to run, addresses that slid by 1% of the length, a whole part called blended, a hole, a creased blend. Self-crossing is left to the checker's own tests.
- The crease reading was tried on a stem widening into a flat foot, with a known crease of 0, 3, 12, 30 or 60 degrees, on even and shaken grids. With five or more facets across the rounding it is within 4 degrees of the truth, certain of every crease of 12 degrees or more, and certain of none that is not there. With two or three facets across a rounding of 90 degrees it calls the rounding itself a crease (up to 28.5 degrees certain).

## Control: a bare Manifold union

Run: `test/joint/bare-union.ts`, `bareUnion`, through `judge` (same call as `node test/joint/run.ts`). Refused in all four cases.

| Joint | Edge, mm | Triangles | Crease, second (certain) | Crease, checker | Touching pairs | Addresses, least part | Band | Marks not met |
|---|---|---|---|---|---|---|---|---|
| y-fork | 0.9 | 5666 | 134.93 (133.63) | 114.39 | 5 | 100% | 0.000 | self-crossing, crease, one-surface, checker |
| y-fork | 0.45 | 21074 | 135.15 (135.00) | 114.58 | 11 | 100% | 0.000 | self-crossing, crease, one-surface, checker |
| leaf-base | 0.6 | 10108 | 123.51 (123.23) | 124.73 | 6 | 99.85% | 0.087 | self-crossing, crease, one-surface, checker |
| leaf-base | 0.3 | 38138 | 123.45 (123.34) | 128.54 | 5 | 100% | 0.000 | self-crossing, crease, one-surface, checker |

The second reading is within 0.2 degrees of the angle between the exact surfaces in every case.

The other faults are slivers. The union leaves 3 to 10 triangles thinner than 1e-6 mm along the seam; the checker reports them as degenerate, their neighbours as touching, and the touching parts as an undeclared contact. No pair truly crosses.

With `simplify(1e-3)` (`node test/joint/run.ts test/joint/bare-union.ts tidyUnion`, exit 1):

| Joint | Edge, mm | Triangles | Crease, second (certain) | Crease, checker | Touching pairs | Marks not met |
|---|---|---|---|---|---|---|
| y-fork | 0.9 | 5326 | 134.93 (133.63) | 114.43 | 1 | self-crossing, crease, one-surface, checker |
| y-fork | 0.45 | 15266 | 135.15 (134.98) | 109.12 | 5 | self-crossing, crease, one-surface, checker |
| leaf-base | 0.6 | 8606 | 123.50 (122.89) | 130.57 | 2 | self-crossing, crease, one-surface, checker (also one turned triangle) |
| leaf-base | 0.3 | 28692 | 123.42 (123.11) | 166.02 | 0 | crease, checker |

In the last case the crease is the only fault left, and the judge still refuses, naming `join-crease` and `second-crease`, both parts, the place and the angle. For a method built on a Manifold union: removing slivers at 1e-3 mm is not enough by itself.

## Pictures

`node test/joint/pictures.ts` draws both joints with `tools/render.ts` into `captures/plant/` (not in git): whole, close by key light, close by grazing light, and with the blend marked. The control's pictures are `joint-control-*.png`. Looked at: y-fork close by both lights, leaf base whole and grazing. The hard line where the parts meet shows in all of them.

## Methods

D13: method 1 is a Manifold union, then smoothing and refining; method 2 is our own blended join. At most 3 attempts each.

### Method 1, attempt 1: Manifold union with a rounded seam

Code: `src/join/` (`manifoldJoin` in `index.ts`), tests in `test/join/`. One design for both joints; nothing in it knows them.

1. `union.ts`: Manifold unites the meshes. Every triangle carries its own number as face id, so triangles that come out whole keep their vertices, bytes and addresses. The cut ones give the loop where the meshes cross.
2. `seam.ts`: the loop is moved onto the curve where the exact shapes cross.
3. `blend.ts`: a grid is laid along that curve. Each column walks 0.85 radii out over both exact surfaces; the blend is the sum of the two walks, each slowed to a stop by a curve of degree five. It meets both surfaces with their own slope and curvature. Regular rows follow on the surfaces themselves.
4. `ring.ts`: the old triangles under the strip go, and the ring between is filled. New points on a part lie on its exact shape with the address found there. Triangles that would span two charts are split at the border.

If the strip folds or does not fit, it is tried again narrower (0.65, 0.5, 0.35, 0.25 radii), then refused.

What went wrong on the way, each seen in a run of the checker or of the method on the two joints:

- Columns square to the seam wind round a thin rim and cross. On the slender side they now all run along the part.
- A curve drawn only from the ends of the walks had a real crease where the flat of the leaf meets its rim. The checker read 7.7 to 9.4 degrees there, and finer meshes did not make it go away. With the sum of the walks the largest turn between columns shrinks with the column width (2 degrees at 0.011 mm), so that crease is gone.
- Cells cut along their longer diagonal left the checker undecided at the leaf's rim (4.0 give or take 2.8 degrees). They are now cut along the shorter one.
- Irregular triangles within about 0.45 seam radii of the seam cannot be told from a crease, so the regular rows go 0.6 seam radii past the blend.

Before the final settings, the same design at 9 degrees per column, and at 10 per column with 6 per row, also passed the checker's join item in all four cases, so the result does not hang on one mesh.

Judgement: `node test/joint/run.ts src/join/index.ts manifoldJoin`, exit 0, every mark met. HEAD 879e826 plus uncommitted files. Run twice, with the same table; the checker was being revised meanwhile, so the final meshes were also judged once each by the checker as it stood at 11:12 on 2026-12-26 (`crease.ts` sha256 37f0ca76, `join.ts` 24e61ecb): valid in all four cases. The full judgement with 10 runs should be repeated once the checker is final.

| Joint | Edge, mm | Triangles (in, out) | Crossing pairs | Hashes in 10 runs | Addresses, least part | Crease, second (certain) | Crease, checker | Band, second | Band, checker | Surfaces, open edges |
|---|---|---|---|---|---|---|---|---|---|---|
| y-fork | 0.9 | 5864, 7634 | 0 | 1 | 100% | 5.02 (1.00) | 5.00 | 0.765 | 0.769 | 1, 0 |
| y-fork | 0.45 | 22160, 23732 | 0 | 1 | 100% | 4.70 (1.00) | 5.00 | 0.765 | 0.770 | 1, 0 |
| leaf-base | 0.6 | 10172, 13460 | 0 | 1 | 100% | 3.66 (1.00) | 5.00 | 0.780 | 0.807 | 1, 0 |
| leaf-base | 0.3 | 38700, 41306 | 0 | 1 | 100% | 3.65 (1.00) | 4.99 | 0.775 | 0.766 | 1, 0 |

The checker's 5.00 is no near miss: where two facets turn by no more than 5 degrees it reports that turn as it is, so any mesh with facets of up to 5 degrees reads just under the mark.

Other shapes: `node --test test/join/join.test.ts`, exit 0, 13 tests, 0 failed. Checked valid: thin, steep, oval, twisted and nearly stem-thick stalks, a chart border through and beside the join, a stalk on a round end and right through a stem, two joins one after the other, and a narrow blade on its stalk.

Pictures (`captures/plant/joint-manifold-1-*.png`, finer density). Looked at: both joints by key and grazing light. The shading runs through both joins without a line. In the key pictures the only edge at the join is the change of colour between the parts. The flat facets along the leaf's rim are the leaf's own coarse mesh, outside the blend.

Limits found:

- A blade as broad as the round stalk end it sits on (base radius 1.2 mm on a stalk of 1.2 mm) is refused with `no-room-for-blend`. With a base radius of 0.6 mm the join is made, but the checker cannot decide (4.7 give or take 1.7 degrees). With 0.3 mm it is valid.
- The strip costs triangles: 1.6k to 1.8k more than the two parts for the fork, 2.6k to 3.3k for the leaf. Ten leaves joined this way would use most of the 30,000 of a finished plant, so it needs thinning for export.
- It is slow: one join of the final version took 5 to 16 s for the fork and 22 to 43 s for the leaf, on a machine that other work kept busy. No quiet run was made. Nearly all of it is evaluating the exact shapes.
- It needs the carrier of the part named in the join, also when that side is already a joined mesh.

## After the test: whole plants (cloud container, 4 cores, Node 24.24.0)

- Speed: the seam between two columns is read off a polynomial. Evaluations of the exact shapes fell from 312k to 102k for the fork and from 1.23M to 276k for the leaf at the coarse edges. The joint judge still meets every mark (`node test/joint/run.ts src/join/index.ts manifoldJoin`, exit 0).
- A carrier can mesh a place more finely than the rest (`FineZone`), so a coarse plant still has the short edges a join needs.
- The ring between strip and mesh is laid out further when a thin rim cuts across it, and slivers that come out turned over are mended.
- The recipe tries up to five widths and densities on the two bare parts and keeps the first the checker passes.
- 16 seeded joins each, before the last leaf outline change: leaves 14 valid, 2 undecided; forks 13 valid, 3 refused, all three on oval stems; bodies on tips 13 valid, 2 undecided, 1 refused.
