// Why does cylinder 577 miss, when moving the study's branch does not make the study jump?
import * as L from '../verify06/lib.ts';
import * as C from '../verify06/cases.ts';
const { request, fixture } = C.draw(577, false); fixture.branch.length = 400;
const compare = (name: string, response: any) => {
  const r = structuredClone(request); r.response = response;
  const old = L.study.build(r, fixture), q = L.study.normalize(r, fixture), m: any = L.makeLeaf(C.spec(q), C.wrap(q.fixture.branch, true)), x = m.carrier ?? m.rejected;
  const P = L.facesOf(x.lattice), row = request.sampling.across + 1, rows = new Set<string>();
  for (let k = 0; k < P.length; k++) if (Math.abs(P[k] - old.mesh.positions[k]) > 1e-6) { const z = Math.floor(k / 3) % ((request.sampling.stations + 1) * row); rows.add(`${Math.floor(z / row)}:${z % row}`); }
  console.log(name, old.status, m.status, C.diff(old.mesh.positions, P).toExponential(3), rows.size, [...rows].slice(0, 20).join(' '));
};
compare('as drawn', {});
compare('margins rigid', { margins: 'rigid' });
compare('strain hold', { strain: 'hold' });
console.log(JSON.stringify(request.controls), JSON.stringify(request.sampling), JSON.stringify(fixture));
const old = L.study.build(request, fixture);
for (const [name, set] of [['cup', (r: any, f: any, e: number) => { r.controls.cup += e; }], ['curlLeft', (r: any, f: any, e: number) => { r.controls.curlLeft += e; }], ['curlRight', (r: any, f: any, e: number) => { r.controls.curlRight += e; }], ['radius', (r: any, f: any, e: number) => { f.branch.radius += e; }], ['wrap', (r: any, f: any, e: number) => { r.route.wrap += e; }], ['yaw', (r: any, f: any, e: number) => { r.base.yaw += e; }], ['pitch', (r: any, f: any, e: number) => { r.base.pitch += e; }], ['thickness', (r: any, f: any, e: number) => { f.blade.thickness += e; }]] as const) {
  const out: string[] = [];
  for (const e of [1e-12, 1e-11, 1e-10, 1e-9, 1e-8]) for (const s of [1, -1]) { const r = structuredClone(request), f = structuredClone(fixture); set(r, f, s * e); out.push(C.diff(old.mesh.positions, L.study.build(r, f).mesh.positions).toExponential(1)); }
  console.log(name, out.join(' '));
}
