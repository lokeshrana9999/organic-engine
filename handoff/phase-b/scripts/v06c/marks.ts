import { straight, deepest, judge, makeLeaf, carrierObstacle, why, cloud } from './lib.ts';
// Sizes and angles that the builder did not list, plus the usual 14 mm stem.
let ok = 0, refused = 0, worst = 0, solver = 0, valid = 0, checked = 0; const odd: string[] = [];
// cross-check of the two distance functions
{ const S = straight(20, 2.4, 33, 'back'), D = cloud(S.carrier); let e = 0; for (let i = 0; i < 500; i++) { const t = i * 0.7, z = (i % 50) - 25, r = 1 + 0.02 * ((i % 7) - 3); const s = S.carrier.evaluate(S.carrier.charts[0].id, (t / 6.283) % 1, 0.3 + 0.4 * (i / 500)); const p = s.point.map((x: number, k: number) => x + s.normal[k] * (r - 1) * 5); e = Math.max(e, Math.abs(D(p) - S.dist(p))); } console.log('distance functions agree to', e); }
for (const r of [14, 16.5, 21, 30]) for (const aspect of [1, 1.4, 2.4]) for (const deg of [20, 70, 115]) for (const face of ['back', 'front']) {
  const S = straight(r, aspect, deg, face), on = carrierObstacle(S.carrier);
  const spec = { part: 'leaf', blade: { length: 220, maxWidth: 30 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap: 110, face } };
  const m = makeLeaf(spec as any, on);
  if (m.status !== 'ok') { refused++; console.log(r, aspect, deg, face, why(m), m.issues[0].message); continue; }
  ok++;
  const d = deepest(m.carrier, S.dist, 1201, 49); worst = Math.max(worst, -d.least); solver = Math.max(solver, -m.readings.clearance.least);
  const j = judge(m.carrier, S.carrier); checked++;
  if (j.valid && j.state === 'resting') valid++; else odd.push([r, aspect, deg, face, j.state, j.valid, j.depth, j.note].join(' '));
  // control: 1 mm into the leaf, normal to the contact: whole stem moved in y
  const C = straight(r, aspect, deg, face, 1), dc = deepest(m.carrier, C.dist, 401, 25), jc = judge(m.carrier, C.carrier);
  console.log(r, aspect, deg, face, 'skin', d.least.toFixed(5), 'solver', m.readings.clearance.least.toFixed(5), 'checker', j.state, j.valid, j.depth?.toFixed(5), '| control skin', dc.least.toFixed(3), jc.state, jc.valid, jc.depth?.toFixed(3));
}
console.log({ ok, refused, deepestSkin: worst, solver, checked, restingValid: valid }); console.log(odd.join('\n'));
