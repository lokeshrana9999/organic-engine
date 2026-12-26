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
