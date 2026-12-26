// Attempts to get a wrong 'ok', a crash, or a wrong nearest point.
import * as L from './lib.ts';
const base: any = { part: 'leaf', blade: { length: 210 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } };
const go = (name: string, f: () => any) => { try { const r = f(); console.log(`${name}: ${typeof r === 'string' ? r : `${r.status} ${r.issues.map((i: any) => i.message).join(' ')}`}`); return r; } catch (e: any) { console.log(`${name}: THROWS ${e.message}`); return null; } };
const tube = (o: any) => { const m = L.makeTube({ part: 'stem', ...o }) as any; if (m.status !== 'ok') throw new Error('support refused: ' + m.issues[0].message); return m.carrier; };

console.log('--- must fail');
go('stem over the root', () => L.makeLeaf(base, L.carrierObstacle(tube({ points: [[0, 0, -60], [0, 0, 60]], radius: 14 }))));
go('stem behind the leaf', () => L.makeLeaf(base, L.carrierObstacle(tube({ points: [[-80, 0, -60], [-80, 0, 60]], radius: 14 }))));
go('stem along the leaf', () => L.makeLeaf(base, L.carrierObstacle(tube({ points: [[-100, -20, 0], [300, -20, 0]], radius: 14 }))));
go('sheet as the support', () => { const s = L.makeLeaf(base, L.carrierObstacle(tube({ points: [[62, -14.4, -60], [62, -14.4, 60]], radius: 14 }))) as any; return L.carrierObstacle(s.carrier) as any; });
go('rigid margins, front face, deep cup', () => L.makeLeaf({ ...base, controls: { cup: 60 }, route: { face: 'front' }, response: { margins: 'rigid' } }, L.carrierObstacle(tube({ points: [[62, 14.4, -60], [62, 14.4, 60]], radius: 14 }))));

console.log('--- a thin side shoot of the same stem that runs through the blade');
// The stem hooks back so its thin tip pierces the approach part of the blade.
for (const tip of [2, 1, 0.6, 0.4, 0.3]) for (const [x, z] of [[30, 3], [30, 4.1], [31.3, 5.2]]) go(`tip radius ${tip} through the blade at x ${x}, z ${z}`, () => {
  const c = tube({ points: [[120, -20, -90], [120, -20, 0], [115, -24, 60], [70, -60, 70], [x, -50, z], [x, -20, z], [x, 25, z]], radius: [[0, 14], [0.3, 14], [0.5, 5], [0.65, Math.max(tip, 1)], [0.8, tip], [1, tip]] });
  const on = L.carrierObstacle(c), r = L.makeLeaf({ ...base, blade: { length: 260 } }, on) as any;
  if (!r.carrier) return r;
  const d = L.deepest(r.carrier, on.clearance, 2600, 120), v = L.verdict(r.carrier, c, 0.5, 0.5);
  return `${r.status}, solver least ${r.readings.clearance.least.toFixed(4)}, dense look ${d.d.toFixed(4)} at ${d.c} v ${d.v.toFixed(3)}, checker ${v.state} valid=${v.valid}`;
});

console.log('--- nearest point on long or curled supports, against brute force');
const near = (name: string, c: any, NU: number, NV: number, n = 150) => {
  const on = L.carrierObstacle(c), B = L.brute(c, NU, NV), r = L.rng(5), ch = c.charts[0].id; let wrong = 0, w = 0, none = 0, eg = '';
  for (let i = 0; i < n; i++) { const s = c.evaluate(ch, r(), r()), p = L.add(s.point, s.normal, 12 * r() ** 2 - 0.3), a = on.clearance(p), t = B(p); if (!Number.isFinite(a)) { none++; continue; } if (a - t > 1e-5) { wrong++; if (a - t > w) { w = a - t; eg = `${p.map((x) => x.toFixed(2))}: says ${a.toFixed(3)}, true ${t.toFixed(3)}`; } } }
  console.log(`${name}: too large at ${wrong} of ${n}, by up to ${w.toFixed(4)} mm; no answer ${none}. ${eg}`);
};
const helix = (turns: number, R: number, pitch: number, n = 12) => Array.from({ length: turns * n + 1 }, (_, i) => [R * Math.cos((2 * Math.PI * i) / n), R * Math.sin((2 * Math.PI * i) / n), (pitch * i) / n]);
near('tendril, 6 turns, radius 1 on 10, pitch 4', tube({ points: helix(6, 10, 4), radius: 1 }), 24, 4000);
near('tendril, 20 turns, radius 0.8 on 10, pitch 3', tube({ points: helix(20, 10, 3), radius: 0.8 }), 24, 8000);
near('tendril, 40 turns, radius 0.8 on 10, pitch 3', tube({ points: helix(40, 10, 3), radius: 0.8 }), 24, 12000);
near('U-bend, aspect 5', tube({ points: [[0, 0, 0], [0, 0, 60], [25, 0, 85], [50, 0, 60], [50, 0, 0]], radius: 12, oval: 0.2, up: [0, 1, 0] }), 128, 600);
near('U-bend, aspect 5 the other way', tube({ points: [[0, 0, 0], [0, 0, 60], [30, 0, 95], [60, 0, 60], [60, 0, 0]], radius: 12, oval: 0.2, up: [1, 0, 0] }), 128, 600);
near('flat pad, 80 x 8', (L.makeBulk({ part: 'pad', spine: [[0, 0, 0], [0, 0, 60]], sections: [{ at: 0.5, width: 80, height: 8 }] }) as any).carrier, 256, 600);
near('steep neck, radius 20 to 3 to 20', tube({ points: [[0, 0, 0], [0, 0, 80]], radius: [[0, 20], [0.45, 20], [0.5, 3], [0.55, 20], [1, 20]] }), 64, 1500);

console.log('--- higher aspects and tight limits');
for (const k of [3, 4, 6]) for (const face of ['back', 'front']) go(`aspect ${k}, ${face}, bend limit 0.5 mm`, () => {
  const { a, b } = L.oval(18, k), sg = face === 'back' ? -1 : 1, s = L.flat(a, b, [62, sg * (b + 0.4), 0], [0, 0, 1], [1, 0, 0]), r = L.makeLeaf({ ...base, controls: { cup: 0 }, route: { face }, limits: { minBendRadius: 0.5, maxStretch: 1 } }, L.carrierObstacle(s.carrier)) as any;
  return r.carrier ? `${r.status} ${r.issues[0]?.message ?? ''}, analytic skin ${L.deepest(r.carrier, s.dist).d.toFixed(4)}` : r;
});
console.log('--- coarse stations at aspect 2.4');
for (const stations of [20, 60, 120, 320, 1000]) go(`stations ${stations}`, () => { const { a, b } = L.oval(18, 2.4), s = L.flat(a, b, [62, -b - 0.4, 0], [0, 0, 1], [1, 0, 0]), r = L.makeLeaf({ ...base, sampling: { stations } }, L.carrierObstacle(s.carrier)) as any; const x = r.carrier ?? r.rejected; return `${r.status} ${r.issues[0]?.message ?? ''} analytic ${L.deepest(x, s.dist).d.toFixed(4)}`; });
