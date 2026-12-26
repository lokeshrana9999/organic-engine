// Round branches against the vendored solver: own sampler, own wrapper.
import * as L from './lib.ts';
const N = Number(process.argv[2] ?? 1000), D = Math.PI / 180;
const wrap = (desc: any, axis: boolean): any => {
  const b = L.study.createBranch(desc);
  const o: any = { part: 'branch', facetError: 0, clearance: (p: any) => b.clearance(p), foot: (p: any) => { const f = b.foot(p); return { point: L.add(p, f.n, -f.d), normal: f.n, curvature: [0, 0] }; } };
  if (axis) o.axis = (p: any) => b.frameAt(b.foot(p).u).t;
  return o;
};
// Root frame of the study, from its own basePose: read off the first station of a build is not possible for unlocked roots, so rotate here.
const rot = (v: any, ax: number, deg: number) => { const c = Math.cos(deg * D), s = Math.sin(deg * D), i = (ax + 1) % 3, j = (ax + 2) % 3, o = [...v]; o[i] = v[i] * c - v[j] * s; o[j] = v[i] * s + v[j] * c; return o as any; };
const spec = (q: any): any => {
  const { request: r, fixture: f } = q, pl = (v: any) => rot(rot(rot(v, 0, r.base.roll), 2, r.base.pitch), 1, r.base.yaw);
  return { part: 'leaf', blade: f.blade, base: { position: r.base.position, direction: pl([1, 0, 0]), facing: pl([0, 1, 0]), locked: r.base.lockDirection }, controls: r.controls, route: r.route, response: r.response, limits: r.limits, sampling: { stations: r.sampling.stations, across: r.sampling.across } };
};
const diff = (a: any, b: any) => { let m = a.length === b.length ? 0 : Infinity; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
for (const mode of ['plain cylinder', 'tapered and bent']) {
  const tally: Record<string, number> = {}; let ok = 0, over = 0, worst = 0, overNo = 0, worstNo = 0, tubeN = 0, tubeOver = 0, tubeWorst = 0;
  for (let i = 0; i < N; i++) {
    const r = L.rng(i + 1), b = (x: number, y: number) => x + (y - x) * r(), face = r() < 0.6 ? 'back' : 'front', R = b(8, 28), bent = mode !== 'plain cylinder';
    const request = { base: { position: [b(-5, 5), b(-5, 5), b(-5, 5)], yaw: b(-25, 25), pitch: b(-12, 12), roll: b(-25, 25), lockDirection: r() < 0.6 }, route: { wrap: b(20, 220), face, approachWindow: b(6, 24) }, controls: { cup: b(-20, 40), tipBend: b(-60, 60), curlLeft: b(-40, 40), curlRight: b(-40, 40), rootBend: r() < 0.3 ? b(-15, 15) : 0, roll: b(-20, 20), looseTip: b(5, 30) }, sampling: { stations: 100 + 20 * Math.floor(r() * 12), across: 2 * (2 + Math.floor(r() * 5)) } };
    const fixture = { blade: { length: b(150, 260), maxWidth: b(8, 34), thickness: b(0.2, 1.2) }, branch: { length: 160, radius: R, center: [b(50, 85), (face === 'back' ? -1 : 1) * (R + b(-7, 7)), b(-10, 10)], yaw: b(-25, 25), tilt: b(-20, 20), taper: bent ? b(-0.03, 0.03) : 0, bend: bent ? b(-0.012, 0.012) : 0 } };
    const old = L.study.build(request, fixture), q = L.study.normalize(request, fixture), sp = spec(q);
    const mine: any = L.makeLeaf(sp, wrap(q.fixture.branch, true));
    const key = `${old.status}/${old.issues[0]?.code ?? ''} -> ${mine.status}/${mine.issues[0]?.code ?? ''}`; tally[key] = (tally[key] ?? 0) + 1;
    if (old.status !== 'ok') continue;
    ok++;
    const off = mine.carrier ? diff(old.mesh.positions, L.facesOf(mine.carrier.lattice)) : Infinity;
    worst = Math.max(worst, off);
    if (!(off <= 1e-6)) {
      over++;
      const self = [1e-11, -1e-11, 1e-10, -1e-10].map((e) => { const f = structuredClone(fixture); f.branch.center[0] += e; const z = L.study.build(request, f); return z.mesh ? diff(old.mesh.positions, z.mesh.positions).toExponential(1) : z.status; });
      console.log(`  case ${i}: ${key} off ${off.toExponential(3)}; the study against itself at +-1e-11, +-1e-10 mm: ${self.join(' ')}`);
    }
    const no: any = L.makeLeaf(sp, wrap(q.fixture.branch, false)), offNo = no.carrier ? diff(old.mesh.positions, L.facesOf(no.carrier.lattice)) : Infinity;
    if (!(offNo <= 1e-6)) overNo++; if (offNo < Infinity) worstNo = Math.max(worstNo, offNo);
    if (!bent) {
      // The engine's own round tube, through carrierObstacle.
      const a = rot(rot([0, 0, 1], 0, fixture.branch.tilt), 1, fixture.branch.yaw), t = L.makeTube({ part: 'branch', points: [L.add(fixture.branch.center, a, -80), L.add(fixture.branch.center, a, 80)], radius: R }) as any;
      const m: any = L.makeLeaf(sp, L.carrierObstacle(t.carrier)), o = m.carrier ? diff(old.mesh.positions, L.facesOf(m.carrier.lattice)) : Infinity;
      tubeN++; if (!(o <= 1e-6)) { tubeOver++; console.log(`  tube case ${i}: ${m.status} ${m.issues[0]?.message ?? ''} off ${o.toExponential(3)}`); } if (o < Infinity) tubeWorst = Math.max(tubeWorst, o);
    }
  }
  console.log(`\n${mode}: study ok ${ok}; over 1e-6: ${over}, worst ${worst.toExponential(3)}`);
  console.log(`  contract-only obstacle (no axis): over 1e-6 ${overNo} of ${ok}, worst finite ${worstNo.toExponential(3)} mm`);
  if (tubeN) console.log(`  engine tube through carrierObstacle: over ${tubeOver} of ${tubeN}, worst finite ${tubeWorst.toExponential(3)}`);
  console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, n]) => `  ${n} x ${k}`).join('\n'));
}
