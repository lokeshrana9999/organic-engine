// Depth and the 1 mm control, against an analytic ellipse. Scene not axis-aligned.
import * as L from './lib.ts';
const D = Math.PI / 180;
{
  const f = L.flat(20, 9, [3, 4, 5], [0.2, 0.1, 1], [1, 0.3, 0]); let w = 0;
  for (let i = 0; i < 400; i++) { const s = f.carrier.evaluate(f.carrier.charts[0].id, (i * 0.618) % 1, 0.3 + (0.4 * i) / 400); w = Math.max(w, Math.abs(f.dist(s.point)), Math.abs(f.dist(L.add(s.point, s.normal, 0.7)) - 0.7)); }
  console.log('my analytic distance vs the carrier, worst mm', w);
}
console.log('R aspect turn face | status solverLeast analyticWholeSkin | checker depth valid | control: analytic, checker');
for (const R of [18, 14, 25]) for (const k of [1, 1.4, 2.4]) for (const turn of [0, 30, 60, 90, 120]) for (const face of ['back', 'front'] as const) {
  if (R !== 18 && turn % 60) continue;
  const { a, b } = L.oval(R, k), sg = face === 'back' ? -1 : 1, A = turn * D, top = Math.hypot(a * Math.sin(A), b * Math.cos(A)) * 1;
  const h = Math.hypot(a * Math.sin(A), b * Math.cos(A));
  const mk = (shift: number) => L.flat(a, b, [62, sg * (top + 0.4 - shift), 1], [0.08, 0, 1], [Math.cos(A), Math.sin(A), 0]);
  void h;
  const s = mk(0), r = L.makeLeaf({ part: 'leaf', blade: { length: 210 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { face } }, L.carrierObstacle(s.carrier)) as any;
  if (!r.carrier) { console.log(R, k, turn, face, r.status, r.issues.map((i: any) => i.message).join(' ')); continue; }
  const d = L.deepest(r.carrier, s.dist), c = L.verdict(r.carrier, s.carrier, 0.5, 1);
  let ctl = '';
  if (turn % 60 === 0) { const m = mk(1), dm = L.deepest(r.carrier, m.dist, 400, 16), cm = L.verdict(r.carrier, m.carrier, 0.5, 1); ctl = `${dm.d.toFixed(4)} ${cm.state} ${cm.depth.toFixed(4)} valid=${cm.valid}`; }
  console.log(R, k, turn, face, '|', r.status, r.readings.clearance.least.toFixed(5), d.d.toFixed(5), '|', c.state, c.depth?.toFixed(5), c.valid, c.bad.join(';'), '|', ctl);
}
