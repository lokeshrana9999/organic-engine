// The solver now against the one before this round: same status, same shape? Smooth stems from the seeded generator and flat stems.
import * as B from './before/index.ts';
import * as N from 'file:///E:/projects/personal/engine/src/solvers/leaf/index.ts';
import { seeded } from 'file:///E:/projects/personal/engine/test/solvers/leaf/cases.ts';
import { straight } from '../v06c/lib.ts';
const from = Number(process.argv[2] ?? 0), count = Number(process.argv[3] ?? 200); let same = 0, near = 0, far = 0, status = 0, n = 0, most = 0, asked = [0, 0];
const run = (name: string, carrier: any, spec: any) => {
  const spy = (on: any, k: number) => ({ ...on, clearance: (p: any) => { asked[k]++; return on.clearance(p); } });
  const a: any = B.makeLeaf(spec, spy(B.carrierObstacle(carrier), 0)), b: any = N.makeLeaf(spec, spy(N.carrierObstacle(carrier), 1)), x = a.carrier ?? a.rejected, y = b.carrier ?? b.rejected; n++;
  if (a.status !== b.status || a.issues[0]?.code !== b.issues[0]?.code) { status++; console.log(name, a.status, a.issues[0]?.code, '->', b.status, b.issues[0]?.code); }
  if (!x || !y) { if (!x && !y) same++; return; }
  let d = 0; for (let i = 0; i < x.lattice.middle.length; i++) d = Math.max(d, Math.abs(x.lattice.middle[i] - y.lattice.middle[i]));
  if (d === 0) same++; else if (d <= 1e-6) near++; else { far++; if (far < 15) console.log(name, 'differs by', d, a.status); }
  most = Math.max(most, d);
};
for (let s = from; s < from + count; s++) { const c = seeded(s); if (c) run(`seed ${s}`, c.support, c.spec); }
if (!from) for (const r of [18, 25]) for (const k of [1, 1.4, 2.4]) for (const face of ['back', 'front']) for (const maxWidth of [24, 60]) run(`${r} ${k} ${face} ${maxWidth}`, straight(r, k, 20, face).carrier, { part: 'leaf', blade: { length: 200, maxWidth }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap: 100, face } });
console.log({ n, same, near, far, status, most, asked });
