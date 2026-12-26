// No facets: how deep do points of one petal's exact raised surface lie inside its neighbour? Negative = inside.
import { B, bumps, layer, ownVeins, partsOf, studyVeins } from './lib.ts';
import { randomRequest } from './random.ts';
const d = () => B.defaultRequest(), all = (q: any, t: any) => partsOf(q).map((p) => layer(p, 'back', t, 0.45));
const r14 = randomRequest(14), r13 = randomRequest(13);
const cases: [string, any, any[], number, string, string, string, string, number[] | null][] = [
  ['bumps3', d(), partsOf(d()).map((p, i) => layer(p, 'back', bumps(300 + i), 0.45)), 0.3, 'R2P4', 'R2P5', 'back', 'front', [-5.91, 0.94, 11.53]],
  ['random14', r14, all(r14, studyVeins()), 0, 'R2P0', 'R2P1', 'front', 'rim', [1.107, 2.661, 21.585]],
  ['dense', d(), all(d(), ownVeins(12, 1, 0.012, 0.2)), 0, 'R0P1', 'R0P2', 'back', 'front', [-4.26, 3.25, 32.5]],
];
for (const [name, q, L, o, A, C, ca, cc, at] of cases) {
  const pose = (B.makeBud(q, L) as any).pose(o), get = (id: string, chart: string) => {
    const c = pose.carriers.find((x: any) => x.part === id), l = L.find((x) => x.part === id);
    return (u: number, v: number) => { const s = c.evaluate(chart, u, v), h = l.height(chart, u, v).h; return { p: s.point.map((x: number, k: number) => x + h * s.normal[k]), n: s.normal, h }; };
  };
  const run = (X: string, cx: string, Y: string, cy: string) => {
    const S = get(X, cx), T = get(Y, cy), pts: any[] = [], grid: any[] = [], N = 300;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= (cx === 'rim' ? 20 : N); j++) { const u = i / N, v = j / (cx === 'rim' ? 20 : N), s = S(u, v); if (Math.hypot(...s.p.map((x: number, k: number) => x - at![k])) < 0.8) pts.push({ u, v, ...s }); }
    for (let i = 0; i <= N; i++) for (let j = 0; j <= (cy === 'rim' ? 20 : N); j++) { const u = i / N, v = j / (cy === 'rim' ? 20 : N), s = T(u, v); if (Math.hypot(...s.p.map((x: number, k: number) => x - at![k])) < 2) grid.push({ u, v, ...s }); }
    let worst: any = { side: Infinity };
    for (const p of pts) {
      const f = (s: any) => Math.hypot(...s.p.map((x: number, k: number) => x - p.p[k]));
      let b = grid[0], fb = Infinity; for (const g of grid) { const x = f(g); if (x < fb) { fb = x; b = g; } }
      if (fb > 0.4) continue;
      for (let e = 1 / N; e > 1e-7; ) { let moved = false; for (const [du, dv] of [[e, 0], [-e, 0], [0, e], [0, -e]]) { const u = Math.min(1, Math.max(0, b.u + du)), v = Math.min(1, Math.max(0, b.v + dv)), s = T(u, v), x = f(s); if (x < fb) { fb = x; b = { u, v, ...s }; moved = true; } } if (!moved) e /= 2; }
      // Sideways offset means the foot is on the chart's edge: such points say nothing.
      const side = p.p.reduce((sum: number, x: number, k: number) => sum + (x - b.p[k]) * b.n[k], 0);
      if (b.u < 1e-4 && cy !== 'rim' || b.u > 1 - 1e-4 && cy !== 'rim' || b.v < 1e-4 || b.v > 1 - 1e-4) continue;
      if (side < worst.side && Math.abs(side) > 0.5 * fb) worst = { side, dist: fb, from: [p.u, p.v], fromRelief: p.h, foot: [b.u, b.v], relief: b.h, p: p.p };
    }
    console.log(name, `${X} ${cx} points against ${Y} ${cy}`, pts.length, JSON.stringify(worst));
  };
  run(A, ca, C, cc); run(C, cc, A, ca);
}
