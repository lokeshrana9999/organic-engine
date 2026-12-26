import * as L from '../verify06/lib.ts';
import * as C from '../verify06/cases.ts';
import * as O from '../fix06-before/index.ts';
for (const [i, bent] of [[46, true], [101, true], [116, false], [116, true], [136, true]] as const) {
  const { request, fixture } = C.draw(i, bent); if (!bent) fixture.branch.length = 400;
  const q = L.study.normalize(request, fixture), on = C.wrap(q.fixture.branch, true), x: any = O.makeLeaf(C.spec(q), on), d = L.deepest(x.carrier, on.clearance, 2600, 60);
  const p = x.carrier.evaluate(d.c, d.u, d.v).point, e = [-0.4, -0.2, 0, 0.2, 0.4].map((o) => on.clearance(x.carrier.evaluate(d.c, d.u, Math.min(1, Math.max(0, d.v + o / request.sampling.stations))).point).toFixed(3));
  const f = on.foot(p), eng = bent ? null : L.brute(C.tubeOf(fixture, 200))(p);
  console.log(i, bent, request.sampling, 'old ok leaf, exact skin', d.d.toFixed(4), d.c, 'u', d.u.toFixed(3), 'station', (d.v * request.sampling.stations).toFixed(2), '| along', e.join(' '), '| foot ok', Math.abs(L.dot(L.add(p, f.point, -1), f.normal) - d.d) < 1e-9, eng, '| old least', x.readings.clearance.least);
}
