# Missing capabilities and uncertainties

Ranked by how much they block a unified tool. Evidence labels are defined in IMPLEMENTATION-AUDIT.md.

## Ranked gaps

| Rank | Gap | Why it matters | Evidence | Closest existing part | Size |
|---|---|---|---|---|---|
| 1 | **Contact solves that accept a height field** | Without it every carved design with touching parts breaks | 12,087 crossings; fixed by a constant allowance that widens the bud 27% | Bud `solveRings`, leaf offset | Medium |
| 2 | **A shared obstacle and contact interface** | Each solver sees one partner | Leaf `ok` with 921 crossings | Leaf `branch` object | Medium |
| 3 | **Tolerant resting contact** | Organic parts rest, they do not coincide | 252 false faults | Gasket exact classes | Medium |
| 4 | **Organic joints between solids**: stem to receptacle, leaf to stem, branches | A plant is mostly joints | 243 overlapping crossings in the assembly | Socket adapter, one hole and one tube | Large |
| 5 | **Self-crossing gate for free sculpting** | Clay accepts broken surfaces | 14 to 957 crossings, `ok` | Botanical `checkFold`, gasket `inspect` | Small |
| 6 | **Periodic addresses** | Stems and tubes are closed around | 0.558 mm jump at the seam | Clay's declared seams | Small to medium |
| 7 | **Refinement after a solve** | Carriers are too coarse for detail | Petal veins invisible in the assembly | Clay `refineAdaptive` with any surface function | Medium |
| 8 | **Shell bending under load** | Pressing a petal should bend it | Soft refuses shells or thins walls | Leaf spine controls | Large |
| 9 | **Branching carriers** | No product has a true fork | Socket and duct state one tube [S] | Transition rings | Large |
| 10 | **Growth, taper and variation across many parts** | Whole plants need families of parts | Nothing found [C] | Seeded overrides per vein | Medium |
| 11 | **Physical behaviour** | All eight disclaim it [S] | None | None | Out of scope for now |

## Uncertainties

**Could change the architecture**
- Will a *local* relief allowance (only under overlaps) avoid the wider bud? Tested only as one constant.
- Can the leaf route solver run on a general surface without losing speed and its convergence? 187 of the 4,169 poses in its own sweep suite end in numerical failure when I run it [O].
- Does certified motion hold for a flower carrying relief? Not run.
- How does contact behave on curved presses? Only a flat plate was inspected.

**Would change priorities only**
- Real graphics speed. Everything here is software rendered.
- Behaviour above about 450,000 triangles.
- Whether artists accept "gets 29.6° of 150°" style answers. No users were involved.

## What could not be tested

- **Real GPU, Firefox, Safari, touch, pen.** Only headless Chromium 161 with software rendering ran. A full Chromium build failed to download; the headless shell worked.
- **The shipped browser and benchmark suites.** Not run; my own browser sessions replaced them. Shipped browser pass counts are therefore claims here.
- **The single-file builds in `dist/`.** Not opened. Only the source versions were.
- **Clay commit time.** My measurement hit a cache.
- **Closed clay bodies under the soft press**, and **a real stem to receptacle joint**. No product can produce the input.
- **Duct snapshot rebuild across platforms.** My file filter matched no example.
- **Full control ranges.** I drove selected extremes through the interface, not every control. Bud petal sliders and socket flex were exercised through the core, not the screen.
- **Manufacturing, strength, biology.** Outside every product's claims.
