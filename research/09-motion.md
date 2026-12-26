# Motion: joints, bones and clips (step 13)

Measured on 2026-12-26 in the cloud (Linux, Node 24, 4 cores) on the code of commits 1a82acd and 3db57c7.

## How a clip is made

1. A clip names recipe values and what they are at which second. A stem can have `joints`, places where it turns more sharply, so limbs move through the same recipe values as everything else.
2. The mesh is made once, from the still design. Its triangles never change during the clip.
3. For each frame the recipe is worked out as it stands at that moment. Parts that stand free, such as petals, take their exact shape on the same triangles. Parts grown together follow bones placed from their exact shapes.
4. The checker judges every frame, then the way from each frame to the next, in which every vertex goes straight. An interval it cannot certify is halved, up to four times.
5. The findings join the report of the revision, so a revision with a clip is valid only if the clip holds.

## Bones

Each part gets the fewest bones, from 1 to 24, with which it follows its exact motion within 0.4% of its length by itself. Weights along a part are a smooth curve through the bones; at a join they spread from one part into the other. The checker then measures the finished mesh against the exact motion and fails over 1% (D33).

What "exact" means inside a joint is not defined, so vertices in the blend and in the spread of the weights are left out of that measure. They are still judged at every frame like the rest of the surface.

## What was tried

| Clip | Vertices | Frames | Bones | Result | Largest stray from exact motion |
|---|---|---|---|---|---|
| Bud opens from closed to open, 3 s | 42,478 | 25 | 0 | whole motion certified, 53 s | none, exact |
| Half-open flower opens from closed, 3 s | 45,000 asked for | 25 | 0 | whole motion certified, 72 s | none, exact |
| One leg swings on a body, 1.2 s loop | 11,448 | 11 | 13 | whole motion certified | 0.38 mm, 0.39% |
| Four legs walk, body with neck and tail, 1.2 s loop | 16,062 | 11 | 59 | whole motion certified, 25 s | 0.39 mm, 0.39% |
| Two legs swung into each other | 5,866 | 9 | 49 | fails with the second and both names | 0.20 mm |

A creature may have 75 bones (D16).

## Found on the way

- Two parts that share a list in memory moved together. Copies for clips and sliders are now made so that nothing is shared.
- A flower tilted 20 degrees on a stem of 2 mm radius was refused: its rounding fitted the two bare parts but not the plant's own mesh. The builder now goes on to the next rounding.
- Planned moments of a clip were all kept in memory, 150 MB each on the finished plant. They are now worked out when their frame is due.

## The speed change of 2026-12-26

One full slider test on the finished plant (109,433 vertices, six sliders at their widest), alone on the machine except where noted:

| Code | Positions | Time for them | Whole call | Peak memory | Ranges |
|---|---|---|---|---|---|
| before (8994f04), other work running | 19 | 13.0 min | 15.0 min | not measured | all kept |
| change as proposed | 19 | 9.3 min | ran out of memory (16 GB) | | |
| with one shared limit on remembered points | 26 | 11.4 min | 12.9 min | 3.7 GB | `opening` cut to 18 to 100, `flowerSize` to 85 to 120 |
| and small variations finding their own spacing | 19 | 10.2 min | 11.6 min | 4.0 GB | all kept |

The third row is why a variation keeps its design's spacing only while it gets about as many vertices as were asked for: on a small closed flower the design's spacing was too coarse and petals cut into each other.
