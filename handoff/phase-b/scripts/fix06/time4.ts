// Warm build: solver now, vendored round build, and the obstacle, in one loop so load hits all alike.
import * as L from '../verify06/lib.ts';
import * as O from '../fix06-before/index.ts';
const p = (t: number[]) => `min ${L.med(t, 0).toFixed(1)} median ${L.med(t).toFixed(1)} p95 ${L.med(t, 0.95).toFixed(1)} max ${Math.max(...t).toFixed(1)}`;
const spec = (i: number, len: number, face: string): any => ({ part: 'leaf', blade: { length: len + 0.01 * i }, route: { face }, base: { position: [0, 0, 0.01 * i], direction: [1, 0, 0], facing: [0, 1, 0] } });
for (let round = 0; round < 2; round++) for (const k of [1, 1.4, 2.4]) for (const len of [160, 210]) for (const face of ['back', 'front']) {
  const { a, b } = L.oval(18, k), g = face === 'back' ? -1 : 1, s = L.flat(a, b, [62, g * (b + 0.4), 0], [0, 0, 1], [1, 0, 0]), on = L.carrierObstacle(s.carrier);
  const now: number[] = [], obs: number[] = [], ven: number[] = [], was: number[] = [], before = O.carrierObstacle(s.carrier); let st = '', ev = 0;
  for (let i = 0; i < 75; i++) {
    const t0 = performance.now(), r = L.makeLeaf(spec(i, len, face), on), t1 = performance.now(); st = r.status; ev = r.readings!.clearance.evaluated;
    O.makeLeaf(spec(i, len, face), before); const t9 = performance.now(); L.carrierObstacle(s.carrier); const t2 = performance.now();
    L.study.build({ base: { position: [0, 0, 0.01 * i] } }, { blade: { length: len }, branch: { radius: 18, center: [62, -18.4, 0] } }); const t3 = performance.now();
    if (i >= 15) { now.push(t1 - t0); obs.push(t2 - t9); was.push(t9 - t1); ven.push(t3 - t2); }
  }
  if (round) console.log(`aspect ${k} length ${len} ${face} ${st}: leaf ${p(now)} | before ${p(was)} | obstacle ${L.med(obs).toFixed(1)} | vendored ${p(ven)} | ratio ${(L.med(now) / L.med(ven)).toFixed(2)}, over 30: ${now.filter((x) => x > 30).length}, asked ${ev}`);
}
