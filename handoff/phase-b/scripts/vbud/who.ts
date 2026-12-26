// Where my mesh and the project's disagree: which charts cross, and my detector on the project's own triangles.
import { B, bumps, cross, layer, mesh, partsOf, studyVeins } from './lib.ts';
import { randomRequest } from './random.ts';
import { applyRelief, assemble } from 'file:///E:/projects/personal/engine/src/mesh/index.ts';
for (const name of ['random14', 'bumps3']) {
  const q = name === 'random14' ? randomRequest(14) : B.defaultRequest(), o = name === 'random14' ? 0 : 0.3;
  const L = partsOf(q).map((p, i) => layer(p, 'back', name === 'random14' ? studyVeins() : bumps(300 + i), 0.45)), pose = (B.makeBud(q, L) as any).pose(o);
  for (const e of [0.6, 0.3]) {
    const w: any = (assemble(pose.carriers.map((c: any) => { let m = c.tessellate(e); for (const l of L) if (l.part === c.part) m = (applyRelief(m, l, c) as any).mesh; return m; })) as any).mesh;
    const r = cross({ P: w.positions, I: w.indices, own: w.trianglePart }, 0.1); console.log(name, 'my detector on the project mesh', e, r.count, r.gap, r.names);
  }
  const m = mesh(pose, L, 60, 110), per = 2 * (60 * 110 * 2 + 252 * 4), F = 60 * 110 * 2, chart = (t: number) => (t % per < F ? 'front' : t % per < 2 * F ? 'back' : 'rim');
  for (const [a, b] of [['front', 'back'], ['back', 'rim'], ['front', 'rim'], ['rim', 'rim'], ['front', 'front'], ['back', 'back']]) {
    // Give every chart its own owner id, then keep only pairs of different petals.
    const own = Int32Array.from(m.own, (k, t) => 3 * k + ['front', 'back', 'rim'].indexOf(chart(t))), ia = ['front', 'back', 'rim'].indexOf(a), ib = ['front', 'back', 'rim'].indexOf(b);
    const r = cross({ P: m.P, I: m.I, own }, 0, undefined, (x, y) => Math.floor(x / 3) !== Math.floor(y / 3) && ((x % 3 === ia && y % 3 === ib) || (x % 3 === ib && y % 3 === ia)));
    if (r.count) console.log(name, 'charts', a, b, r.count, r.names, r.at);
  }
}
