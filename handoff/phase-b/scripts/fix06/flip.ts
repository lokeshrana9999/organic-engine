// The three plain cylinders that miss 1e-6 mm: is it the spine, or one halving of a margin's lift?
import * as L from '../verify06/lib.ts';
import * as C from '../verify06/cases.ts';
const moves: [string, (r: any, f: any, e: number) => void][] = [
  ['root x', (r, _, e) => { r.base.position[0] += e; }], ['root y', (r, _, e) => { r.base.position[1] += e; }], ['root z', (r, _, e) => { r.base.position[2] += e; }],
  ['branch x', (_, f, e) => { f.branch.center[0] += e; }], ['branch y', (_, f, e) => { f.branch.center[1] += e; }], ['radius', (_, f, e) => { f.branch.radius += e; }],
];
for (const i of [67, 577, 591]) {
  const { request, fixture } = C.draw(i, false); fixture.branch.length = 400;
  const run = (rq: any, fx: any) => L.study.build(rq, fx), old = run(request, fixture), q = L.study.normalize(request, fixture);
  const mine: any = L.makeLeaf(C.spec(q), C.wrap(q.fixture.branch, true)), off = C.diff(old.mesh.positions, L.facesOf(mine.carrier.lattice));
  const stiff = structuredClone(request); stiff.response = { margins: 'rigid' };
  const a = run(stiff, fixture), b: any = L.makeLeaf(C.spec(L.study.normalize(stiff, fixture)), C.wrap(q.fixture.branch, true)), x = b.carrier ?? b.rejected;
  console.log(`case ${i}: off ${off.toExponential(3)}; with the margins held rigid ${C.diff(a.mesh.positions, L.facesOf(x.lattice)).toExponential(2)}`);
  const found: string[] = [];
  for (const [name, move] of moves) {
    search: for (const e of [1e-11, 1e-10, 3e-10, 1e-9, 3e-9, 1e-8, 3e-8, 1e-7]) for (const s of [1, -1]) {
      const r = structuredClone(request), f = structuredClone(fixture); move(r, f, s * e);
      const d = C.diff(old.mesh.positions, run(r, f).mesh?.positions ?? []);
      if (d > 1e-6) { found.push(`${name} ${s * e}: ${d.toExponential(3)}`); break search; }
    }
  }
  console.log('  the study against itself, smallest move that makes it jump:', found.join('; ') || 'none up to 1e-7');
}
const { request, fixture } = C.draw(261, false); fixture.branch.length = 400;
console.log(JSON.stringify({ request, fixture }));
