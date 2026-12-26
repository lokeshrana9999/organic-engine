// Where the solver now departs from the study on round branches: how deep is the study's own shape, on the exact skin?
import * as L from '../verify06/lib.ts';
import * as C from '../verify06/cases.ts';
import * as O from '../fix06-before/index.ts';
for (const [i, bent] of [[257, false], [312, false], [46, true], [312, true], [371, true], [426, true], [623, true]] as const) {
  const { request, fixture } = C.draw(i, bent); if (!bent) fixture.branch.length = 400;
  const q = L.study.normalize(request, fixture), on = C.wrap(q.fixture.branch, true), old = L.study.build(request, fixture), x: any = O.makeLeaf(C.spec(q), on), y: any = L.makeLeaf(C.spec(q), on);
  const d = L.deepest(x.carrier, on.clearance, 2600, 120), e = y.carrier && L.deepest(y.carrier, on.clearance, 2600, 120);
  const again = bent ? undefined : L.brute(C.tubeOf(fixture, 200))(x.carrier.evaluate(d.c, d.u, d.v).point);
  console.log(`case ${i} ${bent ? 'bent' : 'cylinder'}: old solver equals the study to ${C.diff(old.mesh.positions, L.facesOf(x.carrier.lattice)).toExponential(1)}; that shape's exact skin ${d.d.toFixed(4)} mm${again === undefined ? '' : `, by brute force ${again.toFixed(4)}`}; now ${y.status}${e ? ` ${e.d.toFixed(4)} mm` : ''}`);
}
