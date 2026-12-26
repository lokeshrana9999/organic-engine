import { readFileSync, writeFileSync } from 'node:fs';
const p = 'E:/projects/personal/engine/research/05-experiment-bud.md';
let t = readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
const put = (a, b) => { if (t.split(a).length !== 2) throw new Error('not once: ' + a.slice(0, 60)); t = t.replace(a, () => b); };
const between = (from, to, b) => { const i = t.indexOf(from), j = t.indexOf(to, i); if (i < 0 || j < 0) throw new Error(from); t = t.slice(0, i) + b + t.slice(j); };
put('These notes were written at the end from the saved run output, not run by run.', 'These notes were written from the saved run output, not run by run. An independent check then found faults; see "After the independent check". All numbers in Result and Runs are from after that fix.');
put('| Radius growth at 0.45 mm relief, closed bud | 10% | 6.91% for the bare solved surface (what the study measured), 7.93% with the relief itself counted | yes |',
  '| Radius growth at 0.45 mm relief, closed bud | 10% | 7.63% for the bare solved surface (what the study measured), 8.65% with the relief itself counted | yes, for the default flower with the study\'s vein field only |');
put('same bytes: default flower at 21 openings, plus two-petal, edited and swapped-order requests', 'same bytes: default flower at 21 openings, plus two-petal, edited and swapped-order requests; and the checker\'s own 282 poses, 40 random flowers among them');
put('The result holds for relief that is local, like veins. It does not hold for relief that covers a whole face; see Limits.',
`**The 10% holds for one flower and one vein pattern, not for vein relief in general.** Other patterns of the same height reach 11 to 20%, and 5 of the 21 random flowers that the solver accepts exceed 10% with the study's own veins. Nothing may be planned on "10%" for relief or flowers that were not measured. What does hold on everything measured below: when the solver says \`ok\`, no petals cross and they stay within about 0.01 mm of the requested clearance.

## After the independent check

**Fault.** For three closed buds the solver said \`ok\` while raised petals crossed or came within 0.002 to 0.004 mm, crossing or not depending on the mesh. All were reproduced with the verifier's own scripts before anything was changed.

**Cause.** Every rule of the fit worked on the height field, comparing one petal's nodes with the other petal's field. The surface that is shown is a spline through the nodes. Between nodes, roughly 1 mm apart, it does not follow the ripples that narrow veins put into the field, so the field promised room that was not there. More passes could not help: by its own measure the fit was done.

**Fix.** \`clearance.ts\` samples the real surface of every petal each 0.3 mm, adds the relief's bounds (still never a height) and measures the gap to the other petals. \`gapDemand\` in \`fit.ts\` turns each shortfall into more room and the ring is solved on. What is still more than 0.01 mm short of the clearance at the end is reported as \`gap-too-small\`, with observed and limit in mm, and the status is not \`ok\`. Buds without relief never run any of this.

| Case (0.45 mm) | Opening | Before: crossing pairs, project mesh | Before: gap on the verifier's mesh, mm | After: crossing pairs, edges 0.9 to 0.22 mm | After: gap, verifier's mesh |
|---|---|---|---|---|---|
| 12 dense side veins | 0 | 4, 6, 14, 16, 30 | crosses | 0 at all five | 0.055 |
| 7 side veins | 0 | 4 at edge 0.6, else 0 | 0.002 to 0.004 | 0 at all five | 0.057 |
| random flower 13 (asks for 0.04) | 0 | 48 at 0.9, 40 at 0.6, else 0 | 0.003 | 0 at all five | 0.034 |
@@ROWS@@
**Price.** The study's flower grows 7.63% instead of 6.91%, because room that was missing is now there. A solve with relief is several times slower: @@TIME@@

### Growth of other relief and other flowers, closed bud

\`node test/solvers/bud/survey.ts <names>\`, mesh edge 0.6 mm; patterns and seeds in \`test/solvers/bud/patterns.ts\`. Every row marked ok was called valid by the checker, with 0 crossings.

| Relief, 0.45 mm on every outer face | Solver | Gap, mm | Growth | With relief |
|---|---|---|---|---|
| study's veins | ok | 0.0605 | 7.63% | 8.64% |
| 7 side veins | ok | 0.0563 | 11.32% | 11.84% |
| 12 dense side veins, full height | ok | 0.0519 | 19.83% | 21.31% |
| round bumps, seed 1 | ok | 0.0509 | 19.43% | 20.94% |
| round bumps, seed 3 | ok | 0.0485 | 17.79% | 19.28% |
| round bumps, seed 2 | ok | no mesh: relief taller than the bend radius | | |
| whole face | infeasible | no mesh, same reason | | |

7 side veins at 5% opening: 10.26%.

24 random flowers with the study's veins, closed: 21 ok and valid, 3 refused (0 and 11 too thick for their bend, 22 no room). Growth above 10% in five of the 21: flower 4 12.18%, 5 13.57%, 13 13.32%, 16 10.76%, 23 10.14%. Flower 6 has 9.79%, and 10.11% with the relief counted. The other 15 lie between 2.5 and 9.7%. Smallest gap against the clearance asked for: 0.0291 of 0.04 mm (flower 13).`);
between('| Opening | Solver | Checker valid |', '\nFiner mesh, edge 0.3 mm', `| Opening | Solver | Checker valid | Crossing pairs | Touching | Receptacle crossings | Gap, mm | Bare radius | Radius | Growth | Radius with relief | Growth with relief | Passes | Solve, ms |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n${readFileSync('table.md', 'utf8')}`);
put('Gap: smallest distance between two petals with relief on, bare flower in brackets.', 'Gap: smallest distance between two petals with relief on, bare flower in brackets. Solve times come from a machine under heavy load, bare flower in brackets.');
between('Finer mesh, edge 0.3 mm', '0.2 mm of the same relief, closed', '@@FINE@@\n\n');
put('0.2 mm of the same relief, closed: radius', 'Not measured again after the fix: 0.2 mm of the same relief, closed: radius');
between('- **Clearance is a target', '- The 21 openings are samples.', `- **Clearance is kept to 0.01 mm on the solver's samples**, which are 0.3 mm apart, on the smooth surface. A coarse mesh cuts into the rest: flower 13 has 0.0186 mm at edge 0.9 and 0.0291 at 0.6, where 0.04 is asked for. This is a measurement and no proof; the checker decides.\n`);
put("- The solver's `ok` is judged on its own coarse mesh without relief. Only the checker sees the relief.", "- The solver sees the relief's bounds, not its height, so a loose bound costs radius. It does not see that relief is taller than the bend radius; `applyRelief` refuses that (bumps, seed 2).");
put('0.45 mm by 36.6%, more than a constant clearance does.', '0.45 mm by 36.6%, more than a constant clearance does (measured before the fix).');
put('Pictures: `captures/plant/bud-relief-0.png`, `-35.png`, `-100.png` (`node test/solvers/bud/pictures.ts`).',
  'Pictures: `captures/plant/bud-relief-0.png`, `-35.png`, `-100.png` (`node test/solvers/bud/pictures.ts`), at edge 0.15 mm, with the receptacle, the open one from below. Still visible in them: faint steps on the steepest side veins, a slit between two outer petals at the base where the petals are only stuck into the receptacle, and a midrib that starts over 8% of the length because the test field fades in there.');
put('`src/check` had uncommitted changes by another task during the last runs.', `| after the fix: \`node --test --test-name-pattern "clearance, whatever\\|cannot keep" test/solvers/bud/bud.test.ts\` | 1 | 2 | 1: flower 13 has a gap of 0.0186 mm at edge 0.9, below the 60% of the clearance the new test asked of every mesh. The limit was replaced by what the solver promises (0.01 mm) plus the cut of flat facets, edge^2 / 32: looser at edge 0.9 (0.0247 instead of 0.036 for a clearance of 0.06), stricter at 0.45 |
| \`node --test test/solvers/bud/bud.test.ts\`, after the fix | 0 | 16 | 0 |
| \`npm run -s typecheck\` | 0 | | |

\`src/check\` had uncommitted changes by another task during all runs.`);
const lines = (n) => readFileSync(`final/${n}.txt`, 'utf8').split('\n').filter(Boolean);
const dRow = (label, o, before, n) => { const l = lines('d-' + n), bad = l.filter((x) => /project mesh/.test(x) && !/ true 0/.test(x)).length, gap = l.filter((x) => /own mesh \d+ \d+ crossings/.test(x)).map((x) => /crossings (\d+) gap (\S+)/.exec(x)); if (bad || gap.some((g) => g[1] !== '0')) throw new Error(n + ' crosses'); return `| ${label} | ${o} | ${before} | 0 at all five | ${Math.min(...gap.map((g) => +g[2])).toFixed(3)} |\n`; };
put('@@ROWS@@', dRow('random flower 14 (asks for 0.04)', 0, '0 | crosses, 44 to 286 pairs', 'random14') + dRow('round bumps, seed 3', 0.3, '0 | crosses, 6 to 48 pairs', 'bumps3') + dRow("study's veins", 0.9, '0 | 0.025', 'study90'));
const fine = lines('fine').map((x) => JSON.parse(x));
put('@@FINE@@', `Finer mesh, edge 0.3 mm (\`measure.ts 0.45 0.3 2\`, ${fine.map((f) => f.triangles).join(' and ')} triangles): ${fine.map((f) => `opening ${f.opening} valid ${f.valid}, ${f.selfCrossing.crossingPairs} crossings, gap ${f.gap}`).join('; ')}. Closed radius with relief ${fine[0].radiusWithRelief} mm.\n\nBetween the samples (\`survey.ts\`): ${lines('between').map((x) => JSON.parse(x)).map((f) => `${f.opening} valid ${f.valid}, gap ${f.gap}`).join('; ')}.`);
put('@@TIME@@', process.argv[2]);
writeFileSync(p, t);
