# Combination studies

Higher-order combinations, with the experiments that support or sink them. Evidence labels are defined in IMPLEMENTATION-AUDIT.md. Run everything from `experiments/` with `node combos/<file>`.

## Hypotheses and outcomes

| # | Hypothesis before testing | Outcome |
|---|---|---|
| H1 | Detail can be added after any solver finishes | **False.** Only up to a hidden slack; 0.10 mm on the default bud |
| H2 | Relief fails once it exceeds the 0.06 mm clearance | **False.** It survives to 0.10 mm and fails at 0.12. The solver keeps extra room for flat facets |
| H3 | Order matters: carrier, join, then detail | **True** |
| H4 | A tube-like branch can stand in for any duct | **Only for round sections** |
| H5 | The gasket inspector works on unrelated meshes | **True**, except faceted resting contact |
| H6 | Soft compression can serve as a general deformer | **False** for shells and hollow bodies |
| H7 | A leaf on the stem will hit the opening petals | **False** in nine placements. The receptacle was the real blind spot |
| H8 | Interpolating between solved poses is safe | **Only if certified.** Fine at 5% steps, crosses at 25% |

## Study 1. Veined flower that opens (Botanical + Bud + Gasket)

**Relief as an input to contact.** Closed default bud, default vein pattern on every outer face [O]:

| Relief, mm | Crossings, added afterwards | Crossings, entered as clearance |
|---|---|---|
| 0.05 | 0 | 0 |
| 0.10 | 0 | 0 |
| 0.12 | 504 | not run |
| 0.20 | 12,087 | 0 |
| 0.45 | 40,659 | 0 |

At 0.2 mm the budgeted version was also clean at all 12 openings tested. Giving the solver half the allowance was not enough: 2,286 crossings at 0.45 mm.

**Cost.** The closed bud grows from 11.07 to 14.11 mm in radius at 0.45 mm, 27% wider [O]. An artist will see that. Relief should therefore fade where petals overlap [H].

**Certified motion.** `e8` splits the opening into intervals until the inspector certifies straight-line motion between solved poses [O]:

| Flower | Solved poses | Certified intervals | Time | Result |
|---|---|---|---|---|
| Default | 11 | 10 | 10 s | whole motion clear |
| R2P3 20% longer, tip curled 40° | 10 | 9 | 8 s | whole motion clear |
| Inner rings scheduled first | 110 | 9 | 15 s | blocked from 35.2% opening |

This proves the motion that is *drawn* by straight interpolation. It does not prove the solver's own curved path. When that path was declared with its measured deviation, the inspector answered `unresolved` [O].

**Counterexample.** One jump from 0 to 25% crosses at 2,386 pairs. Fixed keyframe spacing is not safe; it must adapt.

**Not tested together:** certified motion of a flower that also carries relief.

## Study 2. Stem through a panel, carved afterwards (Duct + Socket + relief)

`e5`, `e9` [O]:

1. Route a duct. 2. Import it as the socket's tube. 3. Join with bias 3 mm, flex 2 mm, rock 3°. 4. Add a 1.2 mm ridge by station and angle, along the deformed normal.

| Order | Result |
|---|---|
| Duct, socket, relief | `ok`. Amplitude error 2e-15 mm, 704 held vertices unchanged to the last bit, 0 crossings |
| Duct, clay relief, socket | Refused, `PASSAGE_BLOCKED`, although the passage is open |

The false refusal comes from the route probe, which takes ring centres from stations. The adaptive mesh had 337 distinct stations instead of 41. Picture: `screenshots/combos/e9-socket-duct-relief.png`.

## Study 3. Whole plant (Duct + Bud + Leaf + Botanical, judged independently)

`e10`. The stem is a routed duct, the bud is scaled so its neck matches, and a 230 mm leaf wraps 130° round the stem with 1.1 mm veins on its free side. Petals carry 0.12 mm of budgeted relief [O].

| Opening | Petal, petal | Leaf, stem | Leaf, petals | Leaf, base | Stem, base |
|---|---|---|---|---|---|
| 0, 35, 70, 100% | 0 | 0 | 0 | 0 | **243** |

**Visual review.** It reads as one plant (`screenshots/combos/e10-open0.png`, `e10-open1.png`). Leaf veins are clear. Petal relief cannot be seen: the petal grid is far too coarse to carry it.

**What broke**
- **The joint.** Stem and receptacle are two overlapping solids. Nothing here builds that joint.
- **Shared obstacles.** Moving the leaf up 25 mm gives 921 crossings with the receptacle while the leaf still says `ok`. Each solver sees only its own partner.
- **Scale.** The bud had to be enlarged 6.67 times, because the leaf tool refuses branches under 8 mm radius.

## Study 4. Leaf on a routed, flexing stem (Duct + Leaf + Socket)

- Round duct, bend up to 0.008 per mm: works with a 0.02 mm margin [O].
- Flattened duct: 0.95 mm of penetration even with a matched oval [O]. The leaf solver needs the true wall.
- After the panel flexes, a leaf near the joint crosses the tube 346 times; one beyond the held ring stays clear [O].

**Rule.** Contact solves belong after joints and flex in the evaluation order, or attachments must sit on held stations.

## Study 5. Soft, carved cushion (Soft + Botanical + Gasket)

Relief on a gel block, 30% compression [O]. The figure is the share of relief height that remains.

| Relief | Under plate | Under pad | Far from pad | After release |
|---|---|---|---|---|
| 0.45 mm | 6% | 8% | 53% | 100% |
| 2 mm | 14% | 26% | 82% | 100% |

This is a good small product by itself: a tactile cushion with an exact contact report. The loss far from the pad at 30% comes from the squeeze map bending the top, so it is not pure flattening [H].

## Combinations to reject

| Combination | Evidence | Do this instead |
|---|---|---|
| Soft map on petals, leaves, ducts or sockets | Refused, or the wall thins from 3.0 to 1.82 mm with status `ok` | Bend shells along their spine; use soft only on bulk solids |
| Clay's limit surface as the common base | Moves a petal rim 0.53 mm, a coarse leaf 1.11 mm | Use exact addresses; keep only the stroke distance |
| Clay mesh before the socket | False blocked passage | Detail last |
| Detail added after a contact solve | 12,087 crossings at 0.2 mm | Budget the height first |
| Exact contact rules for resting shapes | 252 false crossings for a valid leaf | Add a tolerant contact class |
| Welding parts into one mesh to "simplify" | The inspector treats shared vertices across a seal as a fault [S]; IDs would be lost [H] | Keep parts and declare joints |
| One solver for everything | No evidence for it; the five carriers use different unknowns [C] | Shared interfaces, separate solvers |
