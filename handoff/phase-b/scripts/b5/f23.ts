// Why f23's R2P0 has no mesh. The request is rebuilt as in attack.ts.
import { B, all, cones, rng } from './kit.ts';
export function f(i: number) {
  const x = rng(424200 + i), f = (a: number, b: number) => a + (b - a) * x(), q: any = B.defaultRequest(), g = f(0.8, 1.3);
  q.clearance = f(0.03, 0.12); q.apexLean = { amount: f(0, 4), direction: f(0, 360) }; q.base.radiusX *= g; q.base.radiusY *= g;
  for (const r of q.rings) {
    r.count = Math.max(3, r.count + Math.floor(f(-2, 3))); r.radius *= g; r.angularOffset = f(0, 360); r.overlapDirection = x() < 0.4 ? -1 : 1;
    r.petal.length *= g * f(0.95, 1.05); r.petal.width *= g * f(0.8, 1.15); r.petal.thickness = f(0.3, 0.6); r.petal.taper = f(0.8, 1.5);
    r.closed.bellyRadius *= g; r.open.cup = f(-10, 30); r.open.edgeRoll = f(-15, 20);
  }
  return q;
}
if (process.argv[1].endsWith('f23.ts')) {
  const q = f(23), L = all(q, 'back', cones(23, 30, 0.03), 0.45);
  for (const [name, bud] of [['bare', B.makeBud(q)], ['told', B.makeBud(q, L)]] as any) {
    const p = bud.pose(0);
    console.log(name, p.status, p.room, p.issues.map((i: any) => `${i.code} ${i.parts} ${i.observed}`));
    for (const c of p.carriers.filter((c: any) => c.part.startsWith('R2'))) {
      let k = 0, at = [0, 0], half = 0;
      for (const chart of ['front', 'back']) for (let i = 0; i <= 200; i++) for (let j = 0; j <= 400; j++) {
        const s = c.evaluate(chart, i / 200, j / 400); const m = Math.max(...s.curvature.map(Math.abs)); if (m > k) { k = m; at = [i / 200, j / 400]; }
      }
      half = q.rings[2].petal.thickness / 2;
      const r = [0.9, 0.6, 0.45, 0.3, 0.2].map((e) => { try { return `${e}:${c.tessellate(e).indices.length / 3}`; } catch { return `${e}:none`; } });
      console.log(' ', c.part, 'max curvature of a face', k.toFixed(2), 'at', at, 'half', half.toFixed(3), r.join(' '));
    }
  }
}
