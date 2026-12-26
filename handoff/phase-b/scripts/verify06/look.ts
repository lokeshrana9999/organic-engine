// Why did the odd cases of round.ts happen?
import * as L from './lib.ts';
import * as C from './cases.ts';
console.log('across of the first NaN cases:', [6, 12, 22, 58, 61, 66, 72, 87].map((i) => C.draw(i, false, true).request.sampling.across).join(' '));
for (const across of [2, 4, 6, 8, 10, 12]) {
  const on = L.carrierObstacle((L.makeTube({ part: 'stem', points: [[60, -14.3, -70], [60, -14.3, 70]], radius: 14 }) as any).carrier);
  const base = { part: 'leaf', base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } } as any;
  const m: any = L.makeLeaf({ ...base, sampling: { across } }, on), old = L.study.build({ sampling: { across } }, {});
  console.log('across', across, 'engine', m.status, m.issues[0]?.message ?? '', '| point', m.carrier?.evaluate('front', 0.35, 0.5).point.join(','), '| study', old.status, 'NaN in study mesh', old.mesh.positions.some((x: number) => Number.isNaN(x)));
}
for (const i of [67, 233]) {
  const { request, fixture } = C.draw(i, false, true), old = L.study.build(request, fixture), q = L.study.normalize(request, fixture), sp = C.spec(q);
  const a: any = L.makeLeaf(sp, C.wrap(q.fixture.branch, true)), t: any = L.makeLeaf(sp, L.carrierObstacle(C.tubeOf(fixture))), t2: any = L.makeLeaf(sp, L.carrierObstacle(C.tubeOf(fixture, 80, 60)));
  const P = L.facesOf(a.carrier.lattice), Q = L.facesOf(t.carrier.lattice), row = request.sampling.across + 1, S = request.sampling.stations;
  console.log('\ncase', i, JSON.stringify({ request, fixture }));
  console.log(' solver readings: study', JSON.stringify(old.solver ?? old.diagnostics ?? Object.keys(old)), '\n engine', JSON.stringify(a.readings.solver), JSON.stringify(a.readings.contact), '\n study contact', JSON.stringify(old.contact ?? null));
  console.log(' study self test: root y moved', [1e-9, 1e-7, 1e-6].map((e) => { const r = structuredClone(request); r.base.position[1] += e; return `${e}: ${C.diff(old.mesh.positions, L.study.build(r, fixture).mesh.positions).toExponential(2)}`; }).join('  '));
  for (const [n, X, Y] of [['study vs engine(branch)', old.mesh.positions, P], ['study vs engine tube', old.mesh.positions, Q], ['study vs longer engine tube', old.mesh.positions, L.facesOf(t2.carrier.lattice)]] as const) {
    let w = 0, at = 0, first = -1; for (let k = 0; k < P.length; k++) { const d = Math.abs(X[k] - Y[k]); if (d > w) { w = d; at = k; } if (d > 1e-6 && first < 0) first = k; }
    const v = Math.floor(at / 3), f = Math.floor(first / 3), g = (S + 1) * row;
    const rows = new Set<string>(); for (let k = 0; k < P.length; k++) if (Math.abs(X[k] - Y[k]) > 1e-6) { const z = Math.floor(k / 3) % g; rows.add(`${Math.floor(z / row)}:${z % row}`); }
    console.log(' ', n, w.toExponential(3), 'worst station', Math.floor((v % g) / row), 'col', (v % g) % row, 'first station', Math.floor((f % g) / row), 'points over 1e-6:', rows.size, [...rows].slice(0, 12).join(' '));
  }
}
