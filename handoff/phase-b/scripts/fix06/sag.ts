// Facet sag as measured everywhere (old) against the shortcut (new). Positive: the new one misses that much.
import * as L from '../verify06/lib.ts';
import * as C from '../verify06/cases.ts';
import * as O from '../fix06-before/index.ts';
import { seeded } from 'file:///E:/projects/personal/engine/test/solvers/leaf/cases.ts';
let miss = -9, deeper = -9, n = 0, at = '';
const one = (name: string, spec: any, a: any, b: any) => {
  let x: any; try { x = O.makeLeaf(spec, a); } catch { return; } const y: any = L.makeLeaf(spec, b);
  if (!x.carrier || !y.carrier || C.diff(O.facesOf(x.carrier.lattice), L.facesOf(y.carrier.lattice)) !== 0) return;
  n++; const d = y.readings.clearance.least - x.readings.clearance.least; if (d > miss) { miss = d; at = `${name} old ${x.readings.clearance.least} new ${y.readings.clearance.least} ${x.status} ${y.status}`; } deeper = Math.max(deeper, -d);
};
for (let i = 0; i < 250; i++) { const { request, fixture } = C.draw(i, true), q = L.study.normalize(request, fixture), on = C.wrap(q.fixture.branch, true); one(`branch ${i}`, C.spec(q), on, on); }
for (let s = 0; s < 120; s++) { const c = seeded(s); if (c) one(`seed ${s}`, c.spec, O.carrierObstacle(c.support), L.carrierObstacle(c.support)); }
console.log({ n, miss, at, deeper });
