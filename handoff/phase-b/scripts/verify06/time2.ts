// Warm time on supports that are not straight, each interleaved with a straight aspect 2.4 stem and the vendored build as controls.
import * as L from './lib.ts';
import { seeded } from 'file:///E:/projects/personal/engine/test/solvers/leaf/cases.ts';
const { a, b } = L.oval(18, 2.4), flat = L.carrierObstacle(L.flat(a, b, [62, -b - 0.4, 0], [0, 0, 1], [1, 0, 0]).carrier);
const plain: any = { part: 'leaf', blade: { length: 200 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } };
const t = (f: () => any) => { const s = performance.now(); f(); return performance.now() - s; };
for (let i = 0; i < 40; i++) { L.makeLeaf(plain, flat); L.study.build({}, {}); }
const sets: [string, (s: number) => { on: any; spec: any } | null][] = [
  ['gentle: one bend of 6 mm in 200, round, 24 mm leaf', (s) => { const r = L.rng(s), m: any = L.makeTube({ part: 'stem', points: [[62, -18.4 - 6 * r(), -100], [62, -18.4, 0], [62 + 6 * r(), -18.4, 100]], radius: 18 }); return { on: L.carrierObstacle(m.carrier), spec: plain }; }],
  ['same, aspect 1.4 and tapered', (s) => { const r = L.rng(s), o = L.oval(18, 1.4), m: any = L.makeTube({ part: 'stem', points: [[62, -o.b - 0.4 - 6 * r(), -100], [62, -o.b - 0.4, 0], [62 + 6 * r(), -o.b - 0.4, 100]], radius: [[0, o.a * 1.1], [1, o.a * 0.9]], oval: o.b / o.a, up: [1, 0, 0] }); return { on: L.carrierObstacle(m.carrier), spec: plain }; }],
  ['the builder\'s seeded cases', (s) => { const c = seeded(s); return c && { on: L.carrierObstacle(c.support), spec: c.spec }; }],
];
for (const [name, make] of sets) {
  const mid: number[] = [], c1: number[] = [], c2: number[] = [], cells: number[] = [], obs: number[] = [];
  for (let s = 0; s < 60; s++) {
    let x: any; const o = t(() => { x = make(s); }); if (!x || L.makeLeaf(x.spec, x.on).status !== 'ok') continue;
    obs.push(o); cells.push(x.on.table.cells);
    const p: number[] = [], q: number[] = [], z: number[] = [];
    for (let i = 0; i < 9; i++) { p.push(t(() => L.makeLeaf(x.spec, x.on))); q.push(t(() => L.makeLeaf(plain, flat))); z.push(t(() => L.study.build({}, {}))); }
    mid.push(L.med(p)); c1.push(L.med(q)); c2.push(L.med(z));
  }
  console.log(`${name}: n ${mid.length}, median ${L.med(mid).toFixed(1)}, p95 ${L.med(mid, 0.95).toFixed(1)}, max ${Math.max(...mid).toFixed(1)}, over 30 ms ${mid.filter((v) => v > 30).length} | same loop: straight 2.4 stem ${L.med(c1).toFixed(1)}, vendored ${L.med(c2).toFixed(1)} | obstacle ${L.med(obs).toFixed(1)}, cells ${L.med(cells)}`);
}
