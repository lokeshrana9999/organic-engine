// Warm build time. Every build gets a slightly different leaf, so nothing can be reused.
import * as L from './lib.ts';
const row = (n: string, t: number[]) => console.log(n.padEnd(52), 'min', L.med(t, 0).toFixed(1), 'median', L.med(t).toFixed(1), 'p95', L.med(t, 0.95).toFixed(1), 'max', Math.max(...t).toFixed(1), 'over 30:', t.filter((x) => x > 30).length, 'of', t.length);
const spec = (i: number, len: number): any => ({ part: 'leaf', blade: { length: len + 0.01 * i }, base: { position: [0, 0, 0.01 * i], direction: [1, 0, 0], facing: [0, 1, 0] } });
for (let round = 0; round < 2; round++) for (const k of [1, 1.4, 2.4]) for (const len of [160, 210]) {
  const { a, b } = L.oval(18, k), s = L.flat(a, b, [62, -b - 0.4, 0], [0, 0, 1], [1, 0, 0]), on = L.carrierObstacle(s.carrier), only: number[] = [], both: number[] = [], base: number[] = [];
  let st = '';
  for (let i = 0; i < 90; i++) {
    const t0 = performance.now(), r = L.makeLeaf(spec(i, len), on), t1 = performance.now(); st = r.status;
    L.makeLeaf(spec(i + 0.5, len), L.carrierObstacle(s.carrier)); const t2 = performance.now();
    L.study.build({ base: { position: [0, 0, 0.01 * i] } }, { blade: { length: len }, branch: { radius: 18, center: [62, -18.4, 0] } }); const t3 = performance.now();
    if (i >= 15) { only.push(t1 - t0); both.push(t2 - t1); base.push(t3 - t2); }
  }
  if (round) { row(`aspect ${k} length ${len} ${st}: leaf`, only); row('   obstacle and leaf', both); row('   vendored round build, same loop', base); }
}
