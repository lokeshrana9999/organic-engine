// How far the result of experiment 1 carries: other relief, other flowers.
// Usage: node test/solvers/packed/survey.ts <name[:amplitude][@opening],...> [mesh edge]
// Names as in patterns.ts, and flowers<a>-<b> for a run of random flowers. One line of JSON each.
import { makePacked } from '../../../src/solvers/packed/index.ts';
import { measure, radius } from './measure.ts';
import { sample } from './patterns.ts';

const names = process.argv[2].split(',').flatMap((name) => {
  const run = /^flowers(\d+)-(\d+)(@.*)?$/.exec(name);
  return run ? Array.from({ length: +run[2] - +run[1] + 1 }, (_, i) => `flower${+run[1] + i}${run[3] ?? ''}`) : [name];
});
for (const item of names) {
  const [kind, at = '0'] = item.split('@'), [name, tall] = kind.split(':'), opening = +at, { request, layers } = sample(name, tall ? +tall : undefined), bud = makePacked(request, layers), bare = makePacked(request);
  if (bud.status !== 'ok' || bare.status !== 'ok') { console.log(JSON.stringify({ name, refused: [bud, bare].map((b) => b.status) })); continue; }
  let m: ReturnType<typeof measure>;
  try {
    m = measure(bud, opening, layers, +(process.argv[3] ?? 0.6));
  } catch (error) {
    // Too tight a curl for a mesh, or relief taller than the bend: say so and go on.
    const pose = bud.pose(opening);
    console.log(JSON.stringify({ name: kind, opening, solver: pose.status, room: pose.room, noMesh: String(error).slice(0, 170), issues: pose.issues.map((i) => i.code) }));
    continue;
  }
  const before = bare.pose(opening), r0 = radius(before.solution.positions, bare.receptacle.vertex);
  console.log(JSON.stringify({
    name: kind, opening, solver: m.solver, room: m.room, bare: before.status, valid: m.valid, crossings: m.selfCrossing.crossingPairs, receptacle: m.receptacle, clearance: request.clearance, gap: m.gap,
    growth: +(100 * (m.radius / r0 - 1)).toFixed(2), withRelief: +(100 * (m.radiusWithRelief / r0 - 1)).toFixed(2), passes: m.passes, issues: m.issues.map((x) => x.slice(0, 110)),
  }));
}
