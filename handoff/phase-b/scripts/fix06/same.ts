// The solver now against the one before this round of fixes: same shapes to the bit, and which verdicts changed.
import * as L from '../verify06/lib.ts';
import * as C from '../verify06/cases.ts';
import * as O from '../fix06-before/index.ts';
import { seeded } from 'file:///E:/projects/personal/engine/test/solvers/leaf/cases.ts';
const tally: Record<string, number> = {}, asked = [0, 0];
let bits = 0, least = 0, n = 0;
const both = (name: string, spec: any, a: any, b: any) => {
  let x: any, y: any;
  try { x = O.makeLeaf(spec, a); } catch { x = { status: 'throws', issues: [] }; }
  y = L.makeLeaf(spec, b);
  const key = `${x.status} ${x.issues[0]?.code ?? ''} -> ${y.status} ${y.issues[0]?.code ?? ''}`;
  tally[key] = (tally[key] ?? 0) + 1;
  if (x.status !== y.status) console.log(name, key, y.issues[0]?.message);
  if (!x.carrier || !y.carrier) return;
  n++;
  const off = C.diff(O.facesOf(x.carrier.lattice), L.facesOf(y.carrier.lattice));
  if (off !== 0) { bits++; console.log(name, 'shape differs by', off); }
  least = Math.max(least, Math.abs(x.readings.clearance.least - Math.min(y.readings.clearance.least, Infinity)));
  asked[0] += x.readings.clearance.evaluated; asked[1] += y.readings.clearance.evaluated;
};
for (let i = 0; i < 250; i++) for (const bent of [false, true]) {
  const { request, fixture } = C.draw(i, bent); if (!bent) fixture.branch.length = 400;
  const q = L.study.normalize(request, fixture), on = C.wrap(q.fixture.branch, true);
  both(`branch ${i} ${bent}`, C.spec(q), on, on);
}
for (let s = 0; s < 120; s++) { const c = seeded(s); if (c) both(`seed ${s}`, c.spec, O.carrierObstacle(c.support), L.carrierObstacle(c.support)); }
console.log(tally, `shapes compared ${n}, not the same bits ${bits}, least reading differs by at most ${least}`, asked);
