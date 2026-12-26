# Relationship matrix

All 28 unordered pairs. Every pair has at least one test I ran here. Evidence labels are defined in IMPLEMENTATION-AUDIT.md. Scripts are in `experiments/combos/`, results in `experiments/out/`.

**Ratings.** *Strong*: each side fills a gap in the other. *Useful*: works with a stated adapter. *Weak*: little gained, or a narrow use. *Reject*: the direct combination gives wrong or refused results.

| | Clay | Duct | Bud | Gasket | Leaf | Socket | Soft |
|---|---|---|---|---|---|---|---|
| **Botanical** | Useful | Useful | **Strong** | Useful | **Strong** | **Strong** | Useful |
| **Clay** | | Useful | Reject | **Strong** | Reject | Reject as built | Reject |
| **Duct** | | | Useful | Useful | **Strong** | **Strong** | Reject |
| **Bud** | | | | **Strong** | Useful | Useful, unbuilt | Reject |
| **Gasket** | | | | | Reject for resting contact | Useful | Useful |
| **Leaf** | | | | | | Useful | Reject |
| **Socket** | | | | | | | Reject |

## Pairs led by Botanical

| # | Pair | Rating | What was observed | Discriminating test and result |
|---|---|---|---|---|
| 1 | Botanical + Clay | Useful | Overlapping brush tools with different addresses. Clay measures distance on the surface; botanical uses rest millimetres. A coarse leaf used as a clay mesh moves by up to 1.11 mm on the midrib | Import a 614-triangle leaf: accepted, but reshaped (`e11`). Keep clay's stroke distance, not its base surface |
| 2 | Botanical + Duct | Useful | Leaf addresses have two margins; a tube has none | Undulation wrapped round a tube: 0.558 mm jump at the seam on a 0.45 mm field. The default margin fade removes the jump but leaves a bald stripe (`e11`) |
| 3 | Botanical + Bud | **Strong** | Relief changes how much room petals need | Relief added after the solve: 0 crossings to 0.10 mm, 504 at 0.12, 12,087 at 0.20. Entered as clearance: 0 crossings to 0.45 mm (`e1`, `e1b`) |
| 4 | Botanical + Gasket | Useful | The inspector is a second opinion on folds | Tip curl 180°, cup 60°, arch 60°: both say no crossing (`e11`) |
| 5 | Botanical + Leaf | **Strong** | One gives surface, the other gives pose | 0.45 mm veins on the free side cost nothing. On the contact side they cut 0.353 mm into the branch unless added to the offset (`e2`) |
| 6 | Botanical + Socket | **Strong** | Relief rides on the joined surface through flex | After side bias and flex the amplitude changes by under 2e-15 mm, 0 crossings. Vertex spacing of 2.09 mm is too coarse for 1.6 mm veins (`e12`) |
| 7 | Botanical + Soft | Useful | Pressing should flatten relief | Under a plate, 6 to 11% of 0.45 mm relief is left; far from a pad all of it at 10% compression. Release restores it exactly (`e3b`) |

## Pairs led by Clay

| # | Pair | Rating | What was observed | Discriminating test and result |
|---|---|---|---|---|
| 8 | Clay + Duct | Useful | Clay can carve a duct wall, but smoothing shrinks it | The wall moves 0.0207 du (3.3% of the radius), the flange rim 0.0041. A 12-step inverse fit cuts this to 4e-6. A groove deeper than the radius is accepted with 3,176 crossings (`e4`) |
| 9 | Clay + Bud | Reject | A petal is a thin solid; smoothing rounds its rim | Rim moves 0.53 mm, more than the 0.5 mm thickness (`e11`). Use address relief instead |
| 10 | Clay + Gasket | **Strong** | The inspector finds what clay misses | Clay says `ok`; inspector says fault with 421 crossings, my count 419, in 96 ms (`e11`) |
| 11 | Clay + Leaf | Reject | Same thin-solid problem, and too many faces | Surface moves 0.36 mm; the thinnest place falls from 0.6 to 0.273 mm. The default evaluation grid would need 17 million triangles against a limit of 4 million (`e12`) |
| 12 | Clay + Socket | Reject as built | Clay's adaptive mesh has no clean rings | Carve first, then join: refused with a false "passage blocked" (337 distinct stations). Join first, then add relief: works (`e9`) |
| 13 | Clay + Soft | Reject | Clay surfaces are open; soft needs closed solids | `invalid-input`, `mesh-closed` (`e12`). A closed clay body is untested |

## Pairs led by Duct

| # | Pair | Rating | What was observed | Discriminating test and result |
|---|---|---|---|---|
| 14 | Duct + Bud | Useful | A duct makes a good stem | Stem under a scaled bud looks right, but the two only overlap: 243 crossings (`e10`). A duct section differs from an ellipse by up to 6.3% of the radius at aspect 1.3, so an oval bud base needs a matched section (`e11`) |
| 15 | Duct + Gasket | Useful | Cover rim and outlet share positions, not surface | Inspector: 0 crossings, 69 unresolved touches (`e6`). It rightly refuses to call a rim a seal |
| 16 | Duct + Leaf | **Strong** | A leaf can wrap a routed duct | Round ducts: exact to the facet with 0.005 to 0.02 mm margin. A section flattened to 1.4: 1.62 mm of penetration as a circle, 0.95 mm as an oval (`e7`, `e7b`) |
| 17 | Duct + Socket | **Strong** | A duct is already a stack of rings | Imported at 32, 64 and 128 samples. Edit plus flex: held part moves exactly 0, 0 crossings. A duct flattened to 2.4 is correctly refused for clearance (`e5`) |
| 18 | Duct + Soft | Reject | Open wall refused; closed hollow wall accepted but wrong | A hollow tube squeezed 40%: top wall 3.0 to 1.82 mm, side wall unchanged, status `ok` (`e3`) |

## Pairs led by Bud

| # | Pair | Rating | What was observed | Discriminating test and result |
|---|---|---|---|---|
| 19 | Bud + Gasket | **Strong** | Sampled motion becomes certified motion | Fit switched off: 1,683 crossings found. The full opening of 21 petals is certified between 11 solved poses in 10 s (`e6`, `e8`) |
| 20 | Bud + Leaf | Useful | Leaf and petals did not collide in nine placements, against my prediction | The leaf cannot see the receptacle: moved 25 mm up, still `ok`, 921 crossings (`e10b`, `e10c`) |
| 21 | Bud + Socket | Useful, unbuilt | Socket is the natural way to join stem and receptacle | Only the need is shown: 243 stem and receptacle crossings (`e10`). The bud base is a closed solid without a hole, so the socket has nothing to join to yet |
| 22 | Bud + Soft | Reject | Soft wants one bulky body | Whole bud refused, `mesh-connected`. The receptacle alone is accepted (`e11`) |

## Pairs led by Gasket

| # | Pair | Rating | What was observed | Discriminating test and result |
|---|---|---|---|---|
| 23 | Gasket + Leaf | Reject for resting contact | Exact rules and faceted surfaces disagree | Leaf status `ok`, clearance -0.002 mm; inspector says fault, 252 crossings (`e6`). A small margin or a tolerant contact class is needed |
| 24 | Gasket + Socket | Useful | Clean second opinion | Lining and solid wall of the oblique fixture: 0 crossings (`e11`) |
| 25 | Gasket + Soft | Useful | Flat press contact is exactly coincident | 2,255 contacts, 0 crossings, areas reported for plate and support (`e6`). Contact on a curved press is untested |

## Pairs among Leaf, Socket and Soft

| # | Pair | Rating | What was observed | Discriminating test and result |
|---|---|---|---|---|
| 26 | Leaf + Socket | Useful | Placement decides everything | Leaf near the joint: 0 crossings before flex, 346 after. Beyond the held ring: 0 and 0 (`e12`). Either place leaves on held stations or solve again after flex |
| 27 | Leaf + Soft | Reject | A thin arch should bend, not squash | Refused at 10, 30 and 50%, `volume-not-reached` (`e3`) |
| 28 | Socket + Soft | Reject | A thin wall is not a bulk solid | Solid-wall socket refused at 5 and 20% (`e3`) |

## Patterns

1. **Carrier plus detail** is the strongest relation (3, 5, 6, 16, 17), as long as detail is applied last and its height is budgeted.
2. **Gasket helps almost everyone**, because it reads only triangles. Its one bad fit is faceted resting contact.
3. **Soft is rejected with five of the seven.** It works only with botanical relief and with the inspector. It is a specialist for bulk solids.
4. **Clay's strokes are more reusable than its surface.** All its rejects come from reshaping the base or from adaptive meshes.
