# Results

Measured on 25 December 2026 on an Intel Xeon at 2.60 GHz, 4 cores, 15.7 GiB, Linux, Node 22.24.0, **no GPU**.
Raw output is in `results/`. Trial measurements come from `scripts/verify`, which reads exported triangles with its own
code. "Sampled" means seen at finite probes, with nothing claimed in between. "Exact" means every element was inspected.

## Summary

| Command | Pass | Fail | Unverified |
|---|---|---|---|
| Unit tests | 115 | 0 | 0 |
| `verify` | 129 | 0 | 0 |
| `reach` | 3 | 0 | 0 |
| `budget` | 35 | 0 | 1 |
| `sweep` | 15 | 0 | 0 |
| `transfer` | 1002 | 0 | 0 |
| `bench` | 4 | 1 | 0 |
| `browser` | 79 | 0 | not applicable |

The unverified item: at the fixed 1440 x 1000 camera even the coarsest display changes the silhouette by only 0.79 px,
so **passing the 1 px target there proves little.** Feature sampling is what rejects poor levels in that view. A
close-up camera does break the target (1.75 px at the coarsest level), and the core rejects that level.

The `bench` failure: the first cold build at 40k took 1749 ms against a limit of 1200 ms. It took 1047 ms on the machine
used for the first version. Built alternately on today's machine, the version before the drawing fix averages 1719 ms and this
one 1698 ms, with identical meshes, so the machine is slower, not the code. The limit is missed there all the same.

Two error targets this project set for itself are not met at any tested budget: 1e-5 du geometric error and 2 degrees of
normal variation. The editor shows both as missed.

## Groove

| Quantity | Requested | Achieved | Kind |
|---|---|---|---|
| Intervals per shortest wavelength, from the longest edge in the groove | 8 | 8.73 | exact |
| Same, from the worst gap in measured sections | 8 | 13.3 | sampled |
| Intervals across the turn | 6 | 17.1 | sampled |
| Depth in two nearby parallel sections | within 2% of strength | equal to rounding | sampled |
| Section difference from the reference, p95 | 0.001 du (our limit) | 0.00012 du | sampled |
| Grazing-light shading difference, p95 | 0.035 (our limit) | 0.0126 | sampled |

The groove crosses 8 coarse faces. Removing it changes grazing shading by 0.60, so that test can see a missing groove.
The worst single pixel differs by 0.037. Uniform levels 6 and 7 differ by 0.00032 du at p95 and 0.00079 du at most, and
cuts offset from the grid give the same answer as cuts on it (1.18e-4 against 1.19e-4 du).

## Backside

- The hidden flank is 0.12 du behind the stroke, well inside the 0.18 du brush measured through the air. **0 of its
  20,769 vertices moved**, bit for bit. The same holds for the panel and both sheets.
- A 0.3 du stamp on the bend does wrap round, as it should: 669 back vertices move. The farthest is 0.2999 du away along
  the clay, by paths pulled tight on the triangles.
- `verify` also screens every changed vertex with a cruder path length, which can read up to 0.7% long. It allows 0.5%.
- Pressing one sheet through the other is refused as `infeasible` (`contact-penetration`), and the last valid clay stays.

## Budget

Against a uniform reference of 1,073,152 triangles, at the fixed camera:

| | 40k trial | 120k trial |
|---|---|---|
| Triangles | 39,999 | 119,999 |
| Section difference, both directions, p95 | 0.00056 du | 0.00024 du |
| Section difference, maximum | 0.00088 du | 0.00052 du |
| Silhouette change (steps of 0.25 px) | 0.25 px | 0.25 px |
| Topology failures | 0 | 0 |

Uniform levels 1 and 2 are rejected with reasons and rolled back. A 2,000-triangle budget is reported as infeasible,
not clamped. Uniform level 7 of the whole scene exceeds the 2 million triangle limit, so doubled sampling was checked on
the panel alone: p95 0.00016 du between levels 6 and 7.

## Transfer

The sleeve has its own shuffled indexing, a declared periodic seam, valences from 4 to 8 and a protected loop. A second
version runs the loop through the seam. After each stamp, display change, undo, reload and rebuild, the seam is closed,
heights are continuous across it, the texture-coordinate jump is kept on all 218 seam half edges, parentage is complete
and the protected loop has not moved.

**First failure, kept in the suite.** On the first run a row of overlapping dabs over the seam was refused as
`infeasible`, with the claim that the sampling was finer than the anchor grid. That was false: the marks needed edges of
about 0.02 du.

- *Cause:* where two dabs meet there is a crease, whose normal variation never falls below tolerance. Refinement chased
  it to the end of the grid and reported that as fatal. The same happened where a groove met a protected loop.
- *Extent:* 486 of 1,290 sweep builds were infeasible before the fix. All 128 claims of this kind that were audited were
  false.
- *Fix:* error alone no longer splits a triangle below 1/64 of a wavelength, and what is left over is counted.
- *After:* 328 infeasible, each for a real limit. The stamp row builds at 8k, 40k and 120k.
- *Reproduce:* `node scripts/transfer.mjs transfer-sleeve`. Parameters, faces and later status are in
  `results/failure-log.json`. The core returned no witness IDs at the time, so the log names the coarse faces.

## Other defects found and fixed

**Relief looked flat (worst visible defect).** Under the studio light the broad panel read as a flat plate. Brightness
across 14 unmarked patches of the panel spanned 29 of 255 levels; after lowering the main light and cutting the ambient
light it spans 42. Compare `results/screens/finding-light-before.png` with `served-01-open.png`.

**Reach was 0.8% too long on the bend.** Unfolding the surface once per cell reads slightly short where clay curves both
ways, so a vertex 0.3023 du away moved under a 0.3 du brush, by about a millionth of the strength. Distances are now
re-aimed along the strip actually crossed. That vertex stays still, and a unit test holds it.

## Sweeps

Radius, strength, falloff, spacing and density budget: 101 values each, forward and back, plus 80 paired extremes and 200
seeded mixes. 962 ok, 328 infeasible, 0 unverified, 0 skipped, 0 unexpected. Forward and back results are byte-identical.

The infeasible builds: 167 need more triangles than the budget, 154 would push one sheet through the other, 7 were
refused by display limits. Those 7 were listed but not audited. Every one is in `results/sweep.json`.

## Timings

Node, milliseconds:

| | n | p50 | p95 | worst |
|---|---|---|---|---|
| 40k cold build | 5 | 1242 | 1749 | 1749 |
| 40k warm edit, frozen mesh | 300 | 5.1 | 8.5 | 28.3 |
| 40k warm edit, changing radius | 300 | 12.5 | 17.2 | 23.9 |
| 40k commit with refinement | 300 | 864 | 948 | 1311 |
| - generation | 300 | 227 | 260 | 443 |
| - validation | 300 | 162 | 180 | 270 |
| - building and checking displays, not separable | 300 | 378 | 414 | 605 |
| 120k cold build | 5 | 1824 | 1861 | 1861 |
| 120k warm edit, frozen mesh | 300 | 17.4 | 30.0 | 54.1 |
| 120k warm edit, changing radius | 300 | 29.6 | 47.0 | 72.4 |
| 120k commit with refinement | 60 | 1545 | 1893 | 2161 |

Browser, Chromium 159 with software WebGL, milliseconds. **Timings on a real GPU are unavailable.**

| | 40k p50 / p95 | 120k p50 / p95 |
|---|---|---|
| Draw | 159 / 202 | 239 / 256 |
| Presentation interval while orbiting | 150 / 167 | 250 / 267 |
| Slider preview, computing | 10 / 13 | 26 / 49 |
| Slider preview, until the page has it | 183 / 216 | 296 / 335 |

Side by side, the version before the drawing fix draws at the same speed (169 and 168 ms).

Mesh sizes: 20,114 vertices at 40k, 60,205 at 120k, 135,556 vertices and 268,288 triangles in the contact grid. Peak
memory over the whole benchmark was 780 MiB.

## Drawing

The first version passed its tests and still could not be drawn on. Those tests painted one or two strokes; a person
painted more, and from about the seventh extra stroke every one vanished on release.

- **Cause.** The showcase started at 60,000 triangles. Once the strokes needed more, the commit was infeasible, the
  screen kept the last valid mesh and the failed stroke stayed in the request, so every later stroke failed too.
- **Now.** The core reports the need first and the budget follows it, up to 500,000. A stroke that cannot be made is
  refused alone and leaves nothing behind.
- **Preview.** Painting used to displace the coarse mesh, which showed jagged patches. New strokes are now shaded per
  pixel until their own mesh arrives.
- **Two false refusals.** Paths between two points on the edge of a support cell were lost. And one ray near the rim of a
  ring failed the branch-order check because the level 5 reference is coarser there than the mesh it judges; at level 6
  the two agree. A ray now counts as unstable when either mesh changes order within a pixel. That relaxes the check for
  features under a pixel wide.
- **Test.** 12 strokes painted with real mouse events and no pauses are all kept, at 160,000 triangles, and undo takes
  them off one at a time.

A commit takes about 1.5 s at 60,000 triangles and about 4 s at 215,000 (Node, one run each). Painting goes on meanwhile.

## Known weaknesses

- Drawing runs at about 4 to 7 frames per second in software rendering. On a GPU it was not measured.
- Section, shading and reach limits marked "our limit" are this project's choices. The brief sets none for them.
- The sweep runs on the small scene, and says nothing about values between those it lists.
- Contact depth, branch order and silhouettes are sampled. Silhouettes resolve about half a pixel.
- "True surface" view compares with the level 5 grid, so it reads zero wherever a display shares those vertices. Use the
  Error view for the measured error.
- In grazing light at extreme zoom, shadow edges in grooves are slightly ragged.
- Only Chromium was tested. Touch painting was not.

## Not tested

Real GPUs, other browsers, meshes beyond the generated scenes and sleeves, and files from other 3D programs.
