import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/research/06-experiment-obstacle.md';
let t = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const go = (a, b) => { if (t.split(a).length !== 2) throw new Error(`${t.split(a).length - 1} x ${a.slice(0, 60)}`); t = t.replace(a, () => b); };
go('Started 2026-12-26 on commit 879e826', '**Sections up to "Tests" describe the first build. An independent check found faults in it; "Second round" at the end has the fixes and the marks that hold now.**\n\nStarted 2026-12-26 on commit 879e826');
go('0.070 mm in the leaf\'s shape for a branch with bend 0.01 and taper 0.03 (scratch run `try.ts`).', 'up to 2.10 mm in the leaf\'s shape over 408 tapered and bent branches (see "Second round"; an earlier version of this line gave 0.070 mm, which was one branch).');
go('The study does not repeat itself there either: moving its branch by 1e-11 mm moves its own answer by the same 6.1e-6 mm (`c82.ts`). A margin lift found by 16 halvings flips by one step.', 'The study does not repeat itself there either: a margin lift found by 16 halvings flips by one step. How small a push it takes differs by case: 1e-11 mm here (`c82.ts`), other sizes in "Second round".');
const depth = readFileSync('run-depth.log', 'utf8').split('\n').filter((l) => /^\| (Girth|18|14|25|-)/.test(l) || /^\|---/.test(l)).map((l) => l.replace('self-crossing: parts meet, and it is not settled whether they rest on each other or cross; penetration: ', '')).join('\n');
t = t.trimEnd() + `

# Second round: what the independent check found

Same commit, uncommitted files. Scripts named here are in the scratchpad folder \`fix06\`, or \`verify06\` for the checker's own. Every finding was reproduced first (\`fix06/repro.ts\`, \`before.log\`).

## Findings and fixes

| Finding | Before | Cause and fix | After |
|---|---|---|---|
| \`ok\` with a shoot through the blade | 20 of 24 \`ok\` leaves in \`repro.ts\` deeper than 0.02 mm, up to 1.0 mm | Only the lattice's points and facet middles were looked at. \`skin.ts\` now covers the whole exact skin: each cell is shown clear by distance or tangent plane, or cut in four | 0 of 8 |
| Throws at the blade's edge | 4 of 4 tried cases | u rounded to -1.1e-16; clamped | ordinary refusals |
| \`across\` 10 gives NaN | \`unverified\`, NaN shape | 5 columns do not divide 24 steps; refused as invalid input. A shape that is not finite is never returned | refused |
| Wrong nearest point on a 40-turn coil | 28 of 150, by up to 2.49 mm | Too few starts per turn, and other turns were ruled out too early. Starts now follow the turning of the axis, and a stretch is skipped only when it cannot be closer. Past 8192 starts the support is refused | 0 of 150 |

A clip that only shows between stations is retried once with margins that look at every step of the section. If it stays, the leaf is refused as \`numerical-failure\`, code \`clip-between-stations\`: the shape is bad, but a finer one might do.

**How hard the new check was tried.** \`fix06/hunt.ts\`: 150 seeded shoots, radius 0.25 to 2 mm, random place and slant, blades 16 to 60 mm wide. 45 \`ok\`; a dense look at their exact skin found none deeper than 0.0184 mm. 11 ended \`unverified\`.

**What it rests on.**
- \`carrierObstacle\` answers a new question, \`elsewhere(p, within)\`: how far is the closest *other* stretch of the support. The contract's Obstacle cannot be asked that. Without it the support is taken to be one smooth body, and a second stretch hidden beside a contact could be missed.
- Where a support curves towards the leaf, twice the curving seen at the corners of a cell is allowed for. That is an allowance, not a proof.

## Round branches against the study

\`verify06/round2.ts 700\` (\`fix06/round2.log\`).

| | \`ok\` in the study | Over 1e-6 mm | Of these, the study's own shape is over 0.02 mm deep |
|---|---|---|---|
| Plain cylinders | 462 | 5 | 2 |
| Tapered and bent, with \`axis\` | 408 | 5 | 5 |
| Tapered and bent, contract only | 408 | 408, by up to 2.10 mm | - |

- **Seven departures are on purpose** (\`fix06/seven.ts\`): cylinders 257 and 312, bent 46, 312, 371, 426 and 623. The study's shapes there cut 0.021 to 0.071 mm deep on the exact skin. Four now get a clear leaf, 0.013 to 0.018 mm from the study's; three are refused.
- **Three cylinders (67, 577, 591) miss by 2.6e-5, 7.8e-6 and 1.6e-5 mm**, one halving step of a margin's lift (\`fix06/flip.ts\`, \`c577.ts\`). With margins held rigid all three agree to 5e-10 mm. The study makes the very same jump by itself: 67 when the root moves 3e-10 mm in x, 591 when the radius changes by 1e-11 mm, 577 when the cup changes by 1e-8 degrees. A finer search would leave the study's numbers everywhere; keeping its 16 halvings leaves these. The mark is **not met**.
- Four bent branches keep their shape but read \`unverified\`: past the end of the study's branch its closest point is not at the distance it gives, so nothing can be shown there.
- \`run.ts study\`: 176 of 176 within 1e-6 mm, worst 9.7e-9 mm.
- **The wrap angle means something else without \`axis\`:** the turning of the contact normal instead of the angle around the stem. On tapered or bent stems that is a different leaf, not a rounding matter.

## Depth, both faces

\`node test/solvers/leaf/run.ts depth\`:

${depth}

The default stem of the study, 14 mm, cannot be used at aspect 2.4 with the default 4 mm bend limit: all six of these leaves are refused. **At aspect 2.4 the depth mark holds for stems of about 18 mm girth radius and up.**

\`verify06/marks.ts\` on the fixed solver, against its analytic ellipse: 62 leaves \`ok\`, 4 refused as bend-too-tight. Deepest exact skin 0.0078 mm, solver's own reading 0.0180 mm. The checker calls 60 resting and valid, at most 0.0100 mm. Two front-face leaves at aspect 2.4 (radius 18 and 25) stay **unresolved**: the checker's upper bound is 0.026 mm. All 50 controls with the stem moved 1 mm are faults.

## Seeded cases

\`verify06/seeds.ts 200 0 45\`: 0 of 200 not converged; 163 \`ok\`, 20 overstretched, 14 bend-too-tight, 3 length-shortage. Deepest exact skin 0.0181 mm. The checker left 1 of the first 45 unresolved (seed 39).

## Time

\`fix06/time4.ts\`, last run, 60 warm builds each, ms, medians. The solver before the fixes and the study's round build ran in the same loop. The study's build took 9.9 to 12.0, close to what it takes on a quiet machine.

| Face | Blade, mm | Now | p95 | Before the fixes | Times the study's build |
|---|---|---|---|---|---|
| back | 160 | 22.3 to 23.7 | 33.2 to 37.1 | 17.7 to 18.2 | 2.0 to 2.1 |
| back | 210 | 18.1 to 19.1 | 28.3 to 29.0 | 14.0 to 15.9 | 1.8 to 1.9 |
| front | 160 | **30.7 to 31.4** | 43.8 to 46.1 | 30.1 to 30.7 | 2.6 to 2.9 |
| front | 210 | 24.4 to 26.8 | 33.8 to 37.6 | 23.9 to 24.0 | 2.5 to 2.6 |

So looking at the whole skin costs 3 to 6 ms on the back face. The 30 ms mark holds for medians except on the front face of a 160 mm blade, which was already over it; the first round only timed the back face. With twice the load every row goes over 30.

## Marks now

| Mark | Result |
|---|---|
| At most 0.02 mm deep at aspect 1, 1.4, 2.4 | met by measurement on every leaf that is made. Two of them are unresolved for the checker |
| Warm build under 30 ms | **not met** on the front face of a 160 mm blade (median 31), met elsewhere by the median, not by p95 |
| Study's answers to 1e-6 mm on round branches | **not met**: 3 of 870 by a halving step, 7 on purpose |
| Stem moved 1 mm reads as a fault | met, 50 of 50 |
| Stop when over 10% fail to converge | not reached: 0 of 200 |

## Tests, second round

- \`node --test test/solvers/leaf/leaf.test.ts test/solvers/leaf/obstacle.test.ts\`: exit 1, 30 run, 1 failed ("elsewhere finds the other stretch..."). The test expected distances guessed for a straight arm; the spline bows out. It now measures both arms itself.
- \`node --test test/solvers/leaf/obstacle.test.ts\`: exit 0, 12 run, 0 failed. Only that test file had changed in between.
- \`npm run -s typecheck\`: exit 0.
`;
writeFileSync(file, t);
