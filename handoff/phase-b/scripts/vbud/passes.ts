// Does the fit run out of passes without saying so? Same cases with the default 12 passes a ring and with 60.
import { B, layer, ownVeins, partsOf, radius, studyVeins, verdict } from './lib.ts';
import { randomRequest } from './random.ts';
const cases: [string, any, any, number][] = [['study', B.defaultRequest(), studyVeins(), 0], ['own', B.defaultRequest(), ownVeins(), 0], ['dense', B.defaultRequest(), ownVeins(12, 1, 0.012, 0.2), 0], ['random13', randomRequest(13), studyVeins(), 0]];
for (const [name, q0, t, o] of cases) for (const iterations of [12, 60]) {
  const q = structuredClone(q0); q.fit.iterations = iterations;
  const L = partsOf(q).map((p) => layer(p, 'back', t, 0.45)), bud: any = B.makeBud(q, L), pose = bud.pose(o), bare: any = (B.makeBud(q) as any).pose(o), n = bud.receptacle.vertex, v = verdict(pose, L, 0.6);
  console.log(name, 'iterations', iterations, pose.status, JSON.stringify(pose.solution.fit), 'checker', v.valid, v.pairs, 'growth', (100 * (radius(pose.solution.positions, n) / radius(bare.solution.positions, n) - 1)).toFixed(2));
}
