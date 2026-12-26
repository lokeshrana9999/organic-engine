// The verifier's findings, one line each, on whatever the solver is now.
import * as L from '../verify06/lib.ts';
import * as C from '../verify06/cases.ts';
const base: any = { part: 'leaf', blade: { length: 210 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } };
const say = (f: () => any) => { try { const r = f(); return `${r.status} ${r.issues[0]?.code ?? ''} ${r.issues[0]?.message ?? ''}`; } catch (e: any) { return `THROWS ${e.message}`; } };
for (const [i, bent] of [[261, false], [265, false], [394, false], [40, true]] as const) {
  const { request, fixture } = C.draw(i, bent); if (!bent) fixture.branch.length = 400;
  const q = L.study.normalize(request, fixture);
  console.log('edge', i, say(() => L.makeLeaf(C.spec(q), C.wrap(q.fixture.branch, true))));
}
const stem = L.carrierObstacle((L.makeTube({ part: 'stem', points: [[62, -14.4, -60], [62, -14.4, 60]], radius: 14 }) as any).carrier);
for (const across of [2, 4, 6, 8, 10, 12]) console.log('across', across, say(() => L.makeLeaf({ ...base, sampling: { across } }, stem)));
const helix = Array.from({ length: 40 * 12 + 1 }, (_, i) => [10 * Math.cos((Math.PI * i) / 6), 10 * Math.sin((Math.PI * i) / 6), i / 4]);
const coil = (L.makeTube({ part: 'stem', points: helix as any, radius: 0.8 }) as any).carrier, t0 = performance.now(), on = L.carrierObstacle(coil), t1 = performance.now(), B = L.brute(coil, 24, 12000), r = L.rng(5);
let wrong = 0, most = 0;
for (let i = 0; i < 150; i++) { const s = coil.evaluate('side', r(), r()), p = L.add(s.point, s.normal, 12 * r() ** 2 - 0.3), a = on.clearance(p), t = B(p); if (!(a - t <= 1e-5)) { wrong++; most = Math.max(most, a - t); } }
console.log('coil: wrong', wrong, 'of 150, by up to', most, 'obstacle ms', (t1 - t0).toFixed(0));
const wide: any = { ...base, blade: { length: 260, maxWidth: 60 }, controls: { cup: 0 } };
let hidden = 0, ok = 0;
const pierced = (spec: any, m: any, name: string) => {
  if (m.status !== 'ok') return console.log(name, 'support refused');
  const o = L.carrierObstacle(m.carrier), a = performance.now(), x: any = L.makeLeaf(spec, o), b = performance.now();
  const d = x.carrier ? L.deepest(x.carrier, o.clearance, 2600, 120).d : NaN;
  if (x.status === 'ok') { ok++; if (d < -0.02) hidden++; }
  console.log(name, x.status, x.issues[0]?.message ?? '', `${(b - a).toFixed(0)} ms`, x.carrier ? `skin ${d.toFixed(4)}` : '');
};
for (const tip of [1, 0.8, 0.6, 0.4]) for (const z of [9.8, 10.1, 10.4, 10.7]) pierced(wide, L.makeTube({ part: 'stem', points: [[130, -20.4, -110], [130, -20.4, 0], [128, -26, 70], [95, -75, 85], [60, -75, 40], [60, -45, z], [60, -15, z], [60, 15, z]], radius: [[0, 20], [0.4, 20], [0.55, 6], [0.72, tip], [1, tip]] }), `wide ${tip} ${z}`);
for (const tip of [2, 1, 0.6, 0.4, 0.3]) for (const [x, z] of [[30, 3], [30, 4.1], [31.3, 5.2]]) pierced({ ...base, blade: { length: 260 } }, L.makeTube({ part: 'stem', points: [[120, -20, -90], [120, -20, 0], [115, -24, 60], [70, -60, 70], [x, -50, z], [x, -20, z], [x, 25, z]], radius: [[0, 14], [0.3, 14], [0.5, 5], [0.65, Math.max(tip, 1)], [0.8, tip], [1, tip]] }), `slim ${tip} ${x}`);
console.log(`'ok' ${ok}, of them deeper than 0.02 mm: ${hidden}`);
