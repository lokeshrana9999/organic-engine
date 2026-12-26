// A thin shoot of the stem runs straight through a wide blade, between the solver's sample points.
import * as L from './lib.ts';
const spec: any = { part: 'leaf', blade: { length: 260, maxWidth: 60 }, controls: { cup: 0 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } };
let through = 0, n = 0;
for (const tip of [1, 0.8, 0.6, 0.4]) for (const z of [9.8, 10.1, 10.4, 10.7]) {
  // The stem carries on up, comes back beside the leaf and its shoot crosses the blade at x 60, square to it.
  const m: any = L.makeTube({ part: 'stem', points: [[130, -20.4, -110], [130, -20.4, 0], [128, -26, 70], [95, -75, 85], [60, -75, 40], [60, -45, z], [60, -15, z], [60, 15, z]], radius: [[0, 20], [0.4, 20], [0.55, 6], [0.72, tip], [1, tip]] });
  if (m.status !== 'ok') { console.log('support refused', m.issues[0].message); continue; }
  const on = L.carrierObstacle(m.carrier), r: any = L.makeLeaf(spec, on); n++;
  const x = r.carrier ?? r.rejected; if (!x) { console.log(tip, z, r.status, r.issues[0].message); continue; }
  const d = L.deepest(x, on.clearance, 2000, 160), P = x.evaluate(d.c, d.u, d.v).point, own = L.brute(m.carrier, 48, 3000)(P), v = L.verdict(x, m.carrier, 1, 0.5);
  if (r.status === 'ok' && own < -0.1) through++;
  console.log(`shoot radius ${tip}, z ${z}: solver ${r.status} ${r.issues[0]?.message ?? ''}, solver's least ${r.readings.clearance.least.toFixed(4)} | dense skin ${d.d.toFixed(4)}, brute force ${own.toFixed(4)} at ${P.map((q: number) => q.toFixed(1))} | checker ${v.state} depth>=${v.depth?.toFixed(3)} valid=${v.valid}`);
}
console.log(`'ok' with the shoot over 0.1 mm inside the leaf's skin: ${through} of ${n}`);
