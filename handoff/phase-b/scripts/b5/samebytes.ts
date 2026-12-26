// Local room gives the bytes it gave before the changes, and how long each takes, side by side.
import { all, cones, ridges, studyVeins } from './kit.ts';
import { bumps, ownVeins, layer, partsOf } from '../vbud/lib.ts';
import * as Old from './old/src/solvers/bud/index.ts';
import * as New from 'file:///E:/projects/personal/engine/src/solvers/bud/index.ts';
const d = (): any => New.defaultRequest();
const cases: [string, any[], number[]][] = [
  ['bare', [], [0, 0.4]],
  ['veins', all(d(), 'back', studyVeins(), 0.45), [0, 0.1, 0.5, 1]],
  ['dense', all(d(), 'back', ownVeins(12, 1, 0.012, 0.2), 0.45), [0]],
  ['bumps', partsOf(d()).map((p, i) => layer(p, 'back', bumps(100 + i), 0.45)), [0, 0.3]],
  ['front', all(d(), 'front', ridges(12, 0.8), 0.2), [0, 0.35]],
];
for (const [name, L, os] of cases) {
  const a: any = Old.makeBud(d(), L), b: any = New.makeBud(d(), L, { room: 'local' });
  for (const o of os) {
    const t0 = performance.now(), p = a.pose(o), t1 = performance.now(), q = b.pose(o), t2 = performance.now();
    const same = Buffer.compare(Buffer.from(p.solution.positions.buffer), Buffer.from(q.solution.positions.buffer)) === 0;
    console.log(name, o, 'same bytes', same, p.status, q.status, p.issues.length, q.issues.map((i: any) => i.code + i.observed), 'old', Math.round(t1 - t0), 'new', Math.round(t2 - t1));
  }
}
