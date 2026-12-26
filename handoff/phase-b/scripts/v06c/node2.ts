import { rng, makeTube, carrierObstacle, makeLeaf, why, sub, dot } from './lib.ts';
// 1. A root far from a noded stem. 2. Distances beside the node against a proof: a real surface point closer than the answer.
const R = 16, tube = (high: number, wide: number, z: number) => makeTube({ part: 'stem', points: [[60, -R - 0.3, -100], [60, -R - 0.3, 100]], up: [1, 0, 0], radius: [[0, R], [0.5 + (z - wide / 2) / 200, R], [0.5 + z / 200, R + high], [0.5 + (z + wide / 2) / 200, R], [1, R]] });
const spec = { part: 'leaf', blade: { length: 200, maxWidth: 30 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap: 100 } } as any;
for (const [high, wide, z] of [[1, 1.5, 0], [1, 3, 0], [2, 3, 0], [2, 6, 0], [2, 6, 3], [1, 6, 0], [1, 6, 3], [1.5, 8, 0], [2, 10, 0], [3, 12, 0]]) {
  const m = tube(high, wide, z), on = carrierObstacle(m.carrier), l = makeLeaf(spec, on);
  console.log(`node ${high} high ${wide} wide at z ${z}: clearance at the root ${on.clearance([0, 0, 0])} (axis is ${Math.hypot(60, R + 0.3).toFixed(1)} mm away) -> ${why(l)}: ${l.issues[0]?.message}`);
}
let asked = 0, none = 0, too = 0, most = 0, eg = '';
for (const [high, wide] of [[0.5, 2], [1, 1.5], [1, 3], [2, 3], [2, 6], [3, 8]]) {
  const m = tube(high, wide, 0), c = m.carrier, on = carrierObstacle(c), r = rng(7), S: any[] = [];
  let v0 = 0, v1 = 1; for (let i = 0; i < 20000; i++) { const s = c.evaluate(c.charts[0].id, 0, i / 20000).point; if (s[2] < -wide) v0 = i / 20000; if (s[2] < wide) v1 = i / 20000; }
  // One meridian is enough: the stem is round.
  for (let i = 0; i <= 6000; i++) { const p = c.evaluate(c.charts[0].id, 0, v0 + ((v1 - v0) * i) / 6000).point; S.push([Math.hypot(p[0] - 60, p[1] + R + 0.3), p[2]]); }
  let n = 0, k = 0, big = 0;
  for (let i = 0; i < 2000; i++) {
    const z = (r() - 0.5) * 2.5 * wide, t = r() * 6.283, near = S.reduce((a, q) => (Math.abs(q[1] - z) < Math.abs(a[1] - z) ? q : a)), q = near[0] + 0.02 + r() * 2;
    if (Math.abs(near[1] - z) > 0.05) continue;
    const said = on.clearance([60 + q * Math.cos(t), -R - 0.3 + q * Math.sin(t), z]); asked++;
    if (Number.isNaN(said)) { n++; none++; continue; }
    let truth = Infinity; for (const s of S) truth = Math.min(truth, Math.hypot(s[0] - q, s[1] - z));
    if (said > truth + 1e-3) { k++; too++; big = Math.max(big, said - truth); if (said - truth > most) { most = said - truth; eg = `node ${high}x${wide}, r ${q}, z ${z}: says ${said}, a surface point is ${truth} away`; } }
  }
  console.log(`node ${high} high ${wide} wide: too far ${k}, by up to ${big.toFixed(3)}; no answer ${n}; of 2000`);
}
console.log({ asked, none, too, most, eg });
