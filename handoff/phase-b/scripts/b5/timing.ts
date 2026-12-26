// Solve time a pose, one job on its own. node timing.ts
import { B, all, studyVeins } from './kit.ts';
const V = studyVeins(), q = B.defaultRequest();
const bare: any = B.makeBud(q), t0 = performance.now(), bud: any = B.makeBud(q, all(q, 'back', V, 0.45));
console.log('make', Math.round(performance.now() - t0));
bare.pose(0); bud.pose(0);
for (const o of [0, 0.1, 0.3, 0.5, 0.75, 1]) {
  const run = (b: any) => { const t = performance.now(); const p = b.pose(o); return [Math.round(performance.now() - t), p.status, p.solution.fit.passes]; };
  console.log(o, 'bare', ...run(bare), 'relief', ...run(bud), ...run(bud));
}
