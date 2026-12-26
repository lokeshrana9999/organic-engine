import { makeLeaf, why, makeTube, carrierObstacle, deepest, cloud, judge } from './lib.ts';
// A stem with a node (a raised ring, as on bamboo or a grass stem), narrower than the obstacle's starting places.
const R = 16;
for (const high of [0.3, 1, 2]) for (const wide of [1.5, 3, 6]) for (const at of [0.5, 0.515, 0.53]) for (const face of ['back']) {
  const L = 200, w = wide / 2 / L;
  const made = makeTube({ part: 'stem', points: [[60, -R - 0.3, -100], [60, -R - 0.3, 100]], up: [1, 0, 0], radius: [[0, R], [at - w, R], [at, R + high], [at + w, R], [1, R]] });
  if (made.status !== 'ok') { console.log(high, wide, at, 'support refused', made.issues[0].message); continue; }
  const D = cloud(made.carrier, 90, 4000), ch = made.carrier.charts[0].id; let on: any;
  try { on = carrierObstacle(made.carrier); } catch (e: any) { console.log(high, wide, at, 'obstacle refused', e.message); continue; }
  // the obstacle's own answers near the ring
  let wrong = 0, most = 0; for (let i = 0; i < 400; i++) { const z = (at - 0.5) * L + (i / 400 - 0.5) * 3 * wide, t = i * 0.37, q = R + high * 0.5 + (i % 5) * 0.2, p = [60 + q * Math.cos(t), -R - 0.3 + q * Math.sin(t), z], e = Math.abs(on.clearance(p) - D(p, 3)); if (e > 1e-3) wrong++; most = Math.max(most, e); }
  const m = makeLeaf({ part: 'leaf', blade: { length: 200, maxWidth: 30 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap: 100, face } } as any, on);
  const d = m.carrier ? deepest(m.carrier, D, 801, 201) : null, j = m.carrier && d!.least < -0.02 ? judge(m.carrier, made.carrier, 0.5, 0.5) : null;
  console.log(`ring ${high} high ${wide} wide at ${at}: obstacle wrong ${wrong}/400 by up to ${most.toFixed(3)} | leaf ${why(m)} solver ${m.readings?.clearance.least.toFixed(4)} skin ${d?.least.toFixed(4)} ${d ? d.at : ''} checker ${j ? j.state + ' ' + j.depth?.toFixed(3) : ''}`);
}
