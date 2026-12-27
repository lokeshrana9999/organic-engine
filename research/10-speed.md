# The five speedups of 2026-12-26

The finished plant (about 109,000 vertices, six sliders), on a cloud machine with 4 cores. Seconds for one build, one run each:

| Edit | Before | 1: keep work | 2: shorter formulas | 3: kept answers | 5: compiled |
|---|---|---|---|---|---|
| First build | 116 | 67 | 46 | 32 | 29, seat search included |
| One leaf | about 115 | 7.3 | 4.8 | | 2.7 |
| Height | about 115 | 43 | 24 | 22 | 9.5 |
| Stem thickness | | 36 | | | 9.2 |
| Flower opening | | 3.0 | | | 1.6 |

Empty cells were not measured. Step 4 is the checker: 4.3 to 4.9 s before, 2.4 to 3.0 s after. All variations of the last column passed the checker.

The full slider test (19 positions): **2.8 minutes, 11.6 before**, peak memory 3.3 GB in the main process, no range cut. The speed study had calculated 1 to 2 minutes, so that is missed. What is left in a first build is mostly petals.

One address on a compiled shape takes 0.5 to 0.65 microseconds against 4 to 5 in TypeScript. On random shapes the two differ by at most about 1e-12 in relative terms.

# General shapes in the compiled library (step 10, 2026-12-27)

One first build each in a process of its own, nothing else running, on a cloud machine with 4 cores (Intel Xeon, 2.30 GHz), Node 24.24.0. Middle of the runs, in seconds. Before is commit 8c4d5ea, after is the commit that added this part. All builds came out valid. `node tools/times.ts` runs them again, and `COMPILED=off` before it leaves the library out.

| Build | Vertices | Before | After |
|---|---|---|---|
| Finished plant | 109,322 | 29.7 | PLANT |
| Lobed sheet with curl | 38,732 | 3.2 | 2.2 |
| Pipe with a changing section | 37,348 | 1.8 | 1.0 |
| Ruffled sheet | 37,268 | 9.7 | 1.9 |
| Sheet with a network | 41,671 | 35.5 | 7.0 |
| Hollow pipe | 37,476 | 6.0 | 1.1 |
| Pipe joined to a pipe | 36,931 | 7.0 | 2.3 |
| Hole at 30 degrees in a round wall | 49,288, then 40,000 | 23.5 | 8.0 |
| Two packed rings of 12 sheets | 39,845 | 7.8 | 8.0 |

The packed rings are unchanged: their time goes into the contact solver, which was left out on purpose. So was the plant, whose shapes were in the library already or keep their own formulas so that no old mesh changes.

How it works: Node sends a shape as numbers. Whatever depends only on the place along it (route, section, outline, spine, widths) goes as a table of short Chebyshev rows, fitted to about 1e-13. What depends on both directions, such as effects, regions and networks, goes as a list of fields that holds the lists of the fields it is made of. Rust reads that list and evaluates it, so a new combination needs no new Rust.

At seeded addresses one evaluation took 1 to 3 microseconds, against 3 to 108 in TypeScript. The largest relative difference seen in that comparison was 6.5e-11, on the ruffled sheet. `test/compiled/compiled.test.ts` holds both to 1e-9.

What is left in the network sheet is mostly the refining of the mesh around its lines, which is TypeScript.
