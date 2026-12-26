# Results

Measured on 25 December 2026 at core commit `249605f`, in a fresh clone after `npm ci`. Machine: Intel Xeon at 2.10 GHz, 4 threads, 15.7 GB, Linux, Node 22.24.0, **no GPU**. Full records with parameters, witness IDs and reproduction commands: `verify/report.json`, `verify/transfer-report.json`, `verify/browser-report.json`, `verify/bench.json`.

| Suite | Passed | Failed | Skipped |
|---|---|---|---|
| Independent verification | 811 | 0 | 1 |
| Transfer to the heart-shaped leaf | 26 | 0 | 0 |
| Real browser, served and single file | 119 | 0 | 0 |
| Unit tests | 62 | 0 | 0 |
| Self-test of the measuring tools | 39 | 0 | 0 |

Skipped: `sweep-count/continuity`. The number of side veins is a whole number, so smoothness between steps does not apply. No case is unresolved.

These are observations at sampled points and settings, not proofs for every setting.

## Review cases

**1. One vein on a flat patch.** Read from triangle cuts, at normal and double sampling, with offset cuts. Limit 2 %.

| Vein, cut at 0.5 of its length | Peak asked | Peak measured | Half-height width asked | Half-height width measured |
|---|---|---|---|---|
| Even, normal sampling | 0.4500 mm | 0.4500 mm | 0.8659 mm | 0.8646 mm |
| Even, double sampling | 0.4500 | 0.4500 | 0.8659 | 0.8657 |
| Tapered | 0.6750 | 0.6750 | 1.2448 | 1.2446 |
| Even, patch bent 60° | 0.4500 | 0.4500 | 0.8659 | 0.8646 |

The largest error in all cuts was below 0.5 %. With all layers muted the patch equals its base bit for bit.

**2. Paint, widen, curl, undo.** Left half painted, right half 23 to 46 mm, tip curled 120°.
- Landmarks, found again from the exported triangles, moved less than 1e-12 mm over the surface.
- Painted heights changed by 0 mm. Vertices with paint outside the mask, other half and stem included: 0.
- Undo returned the first mesh bit for bit. A new grain seed left every vein path unchanged.

**3. Three leaves and junctions.** Sparse, strongly veined and rippled meshes are sound (one piece, one closed edge, no turned or crossing triangles).

Declared rule where veins meet: `h = (Σ hᵢ⁶)^(1/6)`, so at most 1.1225 times the tallest of two veins, or 1.2009 for three. Largest measured: **1.1231 on the default leaf**, where three veins can meet, and 1.1225 and 1.2009 on test crossings of two and three equal veins. Every vertex follows the rule to 1e-6 mm.

**4. Deliberate failures.** Both are reported, neither is smoothed away.
- A vein too fine for the mesh: `unverified`, `UNDERSAMPLED`, layer named, points marked. The independent cut confirms the relief is wrong there (over 80 % of the peak missed).
- A ridge higher than a tight bend's radius: `infeasible`, `FOLDED`, layer named. The rejected mesh has 172 turned triangles. On the outer side of the same bend it builds.
- On a very coarse mesh no triangle turns, yet the request is still blocked, from the bend radius.

**5. Heart-shaped leaf.** Separately sampled halves of 38 and 32 mm, lobes 10 mm behind the stem joint.
- Refused without landmark matches, and with crossed or unknown ones.
- With matches: landmarks land on their counterparts, and both lobes behind the base are reported as ambiguous. One stroke (`strokes:S04`) is reported as clipped by 0.34 mm, the same as measured.
- The transfer itself is therefore marked `unverified`, while the resulting mesh passes every check.

**Sweeps.** 101 values forward and back for each of 15 shape and vein settings give identical results both ways. Paired extremes and seeded mixed requests also ran, at half sampling. During a sweep connectivity is frozen, so many steps are `unverified`: veins stretched away from the refined mesh are reported as too coarse until it is rebuilt. The editor rebuilds on release.

## Time and size

Default leaf: 50,811 vertices, 101,288 triangles.

| Milliseconds | p50 | p95 | Worst |
|---|---|---|---|
| Cold build, 7 new processes | 847 | 892 | 892 |
| of which generation / validation | 673 / 178 | 709 / 183 | 709 / 183 |
| **300 warm edits, all checks** | **144** | **182** | **200** |
| of which generation | 27 | 47 | 60 |
| of which validation | 124 | 138 | 152 |
| 60 warm edits with new connectivity | 513 | 630 | 717 |
| Drawing one frame, software rendered | 185 | 240 | 275 |
| Edit to presented frame, software rendered | 254 | 339 | 341 |

Percentiles of the parts do not add up to those of the total. Presentation was measured with `requestAnimationFrame` in headless Chrome, not on a display. **Drawing with a real GPU: not measured.** While dragging, the editor skips the slow self-crossing check and runs it on release.

## Most important visible defect, before and after

In grazing light the feet of the veins looked serrated. Long triangles crossed the line where a vein starts at random angles. The mesh is now fitted to that line; the vein profile and the junction rule are unchanged.

| Error of shaded normals just outside the veins | Before | After |
|---|---|---|
| p95 | 9.5° | 0.01° |
| p99 | 12.3° | 1.8° |
| Worst | 17.7° | 12.8° |

| Before | After |
|---|---|
| ![before](docs/images/vein-feet-before.png) | ![after](docs/images/vein-feet-after.png) |

It costs about 3,300 more vertices and a slower cold build.

## Failures on the way

All of these cases stay in the suite.

| First seen | What happened | Now |
|---|---|---|
| Before `92f3782`, again in `e825444` | Good leaves refused as folded: one triangle was inverted near the base. First witness: leaf-ovate, `fullnessRight: 1`, triangle 540, vertices 12, 3077, 3076. Expected `valid`, observed `FOLDED`. `node verify/verify.mjs --only verdict`, `--only pairs` | Fixed |
| `a53f935` | A damaged snapshot opened as if sound. `--only review3-loader` | Contents are checked against a rebuild |
| `a53f935` | A recipe reached another leaf without landmark matches. `--only review4-recipe-other-leaf` | Refused; the editor asks for matches |
| `a53f935` | Veins locked to spacing vanished on transfer without a word. `--only review5-locked-spacing-transfer` | Reported |
| `a53f935` | Ordinary strokes and half masks warned "too fine". `--only review6-no-false-warnings` | Mesh refined there, limit unchanged |
| `a53f935` | "All patterns off" was overruled by solo. `--only review2-mute-solo` | Fixed |

`verify/first-failures.json` holds the earliest records. It also lists three expectations of the checker that were wrong or too strict and were changed, with the reasons.

## Known limits

- Doubling the sampling of the whole default leaf exceeds the default budget of vertices. It is reported as `unverified`; with a larger budget it is `valid`.
- Veins narrower than about 0.4 mm can exceed the budget too.
- Sideways bend and cupping change distances measured on the 3D surface by a few percent. Widths are exact on the flattened leaf.
- Widening one half opens the angle of its veins. The measured angle is shown beside the requested one.
- If the halves have different widths, a pattern can show a slight kink at the midrib.
- Faint ripple remains inside some veins in extreme close-up, and joints leave a slight bump on the far side of the midrib.
- The self-crossing check skips triangles that share a corner; the fold check covers those.
- Only Chrome was tested. Touch, pen and other browsers were not.
