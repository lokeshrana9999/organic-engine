# Experiment roadmap

Next experiments, in the order that removes the most risk. Each has a pass mark and a point at which to stop. Baselines come from `experiments/out/`.

## Order

| # | Experiment | Decides | Baseline today | Accept when | Stop when |
|---|---|---|---|---|---|
| 1 | **Local height budget in the bud** | Whether relief and contact can live together without a fat bud | Constant budget: +27% radius at 0.45 mm | 0 crossings at 21 openings, radius growth at most 10% | Growth stays above 20% after two designs. Then limit relief under overlaps |
| 2 | **General obstacle for the leaf** | Whether solvers can share neighbours | Flattened duct: 0.95 mm deep | Penetration at most 0.02 mm at aspect 1.0, 1.4 and 2.4; warm build under 30 ms; same answers as today on round branches to 1e-6 mm | More than 10% of 200 seeded cases fail to converge |
| 3 | **Resting contact class** | Whether one inspector can serve every product | Valid leaf: 252 false crossings | Leaf on branch reads "resting"; planted 0.05 mm penetration reads "fault"; all 41 gasket fixtures keep their verdict | Any false pass on the fault library |
| 4 | **Self-crossing gate for sculpting** | Whether free brushes are safe | 14 to 957 crossings accepted | All four crossing sleeve cases refused, strength 0.3 kept, at most 200 ms at 40,000 triangles | More than 1% of the 962 good shipped sweep builds are refused |
| 5 | **Stem to receptacle joint** | Whether plants can be one object | 243 overlapping crossings | One closed surface, no edge with more than two faces, join angle at most 5°, held ring drift 0 | The receptacle needs hand-made rings for each design |
| 6 | **Certified motion with relief** | Whether animation can be trusted for real designs | Plain flower: 10 intervals in 10 s | Full opening certified in under 60 s with 0.2 mm relief | More than 200 solved poses needed |
| 7 | **Periodic address** | Whether leaf layers work on stems | 0.558 mm jump | Jump under 1e-9 mm, no visible stripe in grazing light | None; if it fails, restrict stems to strokes |
| 8 | **Refine after the solve** | Whether detail is visible at sane size | Petal veins invisible; 450,000 triangles at 4 times | Five edges across every vein under 150,000 triangles | Over 400,000 triangles for the default flower |
| 9 | **Shell guard for soft** | Whether deformers can be mixed safely | Tube accepted, wall 3.0 to 1.82 mm | Tube, leaf and socket refused; three stock samples and the receptacle accepted | Any stock sample refused |

## How to run them

**1. Local budget.** In a copy of `bud/src/core/fit.js`, replace the constant clearance with clearance plus the layer bound at each node pair. Measure with `combos/e1-relief-on-bud.mjs`. Control: zero relief must reproduce today's positions exactly.

**2. General obstacle.** Add an optional `branch` argument to a copy of `leaf/core/index.js:43`. Supply `foot` and `clearance` from the duct evaluator. Compare with `combos/e7b-leaf-duct-margin.mjs`. Negative control: a duct moved 1 mm into the leaf.

**3. Resting class.** Classify a pair as resting only if it is declared, the depth is within tolerance and the normals oppose. Never let it count toward a seal.

**4. Gate.** Port the height against bend radius test, then run the inspector on release. Re-run `probes/clay-selfcross.mjs` and the shipped `npm run sweep`.

**5. Joint.** Cut a tagged hole in the receptacle, use it as the socket's panel and the duct as its tube. `combos/e5-duct-socket.mjs` already covers the tube side.

**6. Motion.** Combine `e1` meshes with `e8`. Keep the "inner rings first" schedule as a negative control: it must still be blocked near 35%.

## Rules for all of them

- Fix the pass mark before running.
- Judge with code outside the product under test (`experiments/lib/geo.mjs` or the inspector).
- Include one case that must fail.
- Look at a picture as well as the numbers. Invisible petal veins passed every numeric check.
- Keep `projects/` untouched and run `node tools/baseline.mjs check` at the end.

## Suggested cut-off

Experiments 1 to 4 decide the architecture. If 1 or 2 stops, revise UNIFIED-ARCHITECTURE.md before spending on 5 to 9.
