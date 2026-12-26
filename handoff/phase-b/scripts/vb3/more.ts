// Follow-ups. node more.ts <set>
import { B, all, build, cones, cross, fadeFrom, layer, mesh, partsOf, radius, receptacle, ridges, rng, run, studyVeins, table, verdict } from './kit.ts';
const d = (): any => B.defaultRequest(), V = studyVeins(), set = process.argv[2];
const outer = (chart: string, t: any, a: number) => all(d(), chart, t, a).filter((l) => l.part.startsWith('R0'));
if (set === 'base') for (const [f, a] of [[0.05, 0.45], [0.08, 0.45], [0.02, 0.3]]) run(`outer whorl back from ${f}, ${a} mm`, d(), outer('back', table(fadeFrom(f)), a), [0, 0.3, 0.6, 1]);
if (set === 'const') {
  // The simple rival: no layers, just a larger constant clearance, then the same relief put on.
  for (const [name, t, chart, a] of [['ridges 9 turn 0', ridges(9, 0), 'back', 0.42], ['ridges 20 turn 1.2', ridges(20, 1.2, 8), 'back', 0.42], ['ridges 12 front', ridges(12, 0.8), 'front', 0.3], ['low ridges from .1', ridges(12, 0.8, 4, 0.1), 'back', 0.2], ['veins', V, 'back', 0.42]] as any) {
    const L = all(d(), chart, t, a), q = d(); q.clearance = Math.min(0.5, a + 0.06);
    const told: any = (B.makeBud(d(), L) as any).pose(0), wide: any = (B.makeBud(q) as any), w = wide.pose(0), n = wide.receptacle.vertex, r0 = radius((build(d(), { opening: 0 }) as any).mesh.positions, n), c = cross(mesh(w, L, 80, 150), 0.1);
    let k: any = {}; try { k = verdict(w, L, 0.45); } catch (x) { k = { failed: String(x).slice(0, 100) }; }
    console.log(JSON.stringify({ name, a, local: told.status, localCodes: told.issues.slice(0, 3).map((i: any) => i.code), localGrowth: +(100 * (radius(told.solution.positions, n) / r0 - 1)).toFixed(1), constant: w.status, constantGrowth: +(100 * (radius(w.solution.positions, n) / r0 - 1)).toFixed(1), crossings: c.count, gap: +c.gap.toFixed(4), checker: k.valid, failed: k.failed }));
  }
}
if (set === 'cones') {
  const L = partsOf(d()).map((p, i) => layer(p, 'back', cones(900 + i), 0.45)), pose = (B.makeBud(d(), L) as any).pose(0.22), bare = (B.makeBud(d()) as any).pose(0.22);
  for (const e of [0.6, 0.45, 0.3, 0.2]) for (const [n, p] of [['told', pose], ['bare shape', bare]] as any) { try { const k = verdict(p, L, e); console.log('cones1 @0.22', n, 'edge', e, p.status, k.valid, k.pairs, k.failed.join(' ')); } catch (x) { console.log(n, e, String(x).slice(0, 150)); } }
}
if (set === 'big') { for (const k of [1.8, 2.1]) {
  const q = d(); q.base.radiusX *= k; q.base.radiusY *= k; q.base.height *= k;
  for (const r of q.rings) { r.radius *= k; for (const x of ['length', 'width', 'baseWidth', 'attachLength']) r.petal[x] *= k; r.closed.bellyRadius *= k; r.closed.tipRadius *= k; }
  for (const [a, b] of [[80, 150], [160, 300], [320, 600]]) { const L = all(q, 'back', V, 0.45), p = (B.makeBud(q, L) as any).pose(0), c = cross(mesh(p, L, a, b), 0.1), c0 = cross(mesh((B.makeBud(q) as any).pose(0), [], a, b), 0.1); console.log(`size ${k} own mesh ${a}x${b}`, p.status, c.count, c.gap.toFixed(4), c.names.join(' '), 'bare', c0.count, c0.gap.toFixed(4)); }
} }
if (set.startsWith('mild')) { const [, s] = set.split('-').map(Number); for (let i = s; i < 20; i += 5) {
  // Close to the default: no thin tips, so that bare flowers can be built.
  const x = rng(31337 + i), f = (a: number, b: number) => a + (b - a) * x(), q = d(), g = f(0.9, 1.4);
  q.clearance = f(0.03, 0.1); q.apexLean = { amount: f(0, 3.5), direction: f(0, 360) }; q.base.radiusX *= g; q.base.radiusY *= g;
  for (const r of q.rings) { r.count = Math.max(3, r.count + Math.floor(f(-1, 2))); r.radius *= g; r.angularOffset = f(0, 360); r.overlapDirection = x() < 0.4 ? -1 : 1; r.petal.length *= g * f(0.97, 1.03); r.petal.width *= g * f(0.85, 1.08); r.petal.thickness = f(0.3, 0.5); r.closed.bellyRadius *= g; r.closed.tipRadius *= g; r.petal.attachLength *= g; r.petal.baseWidth *= g; }
  const bare = (B.makeBud(q) as any).pose(0);
  run(`mild${i} ${i % 2 ? 'cones' : 'veins'} bare port ${bare.status}`, q, all(q, 'back', i % 2 ? cones(50 + i, 12, 0.05) : V, 0.45), [0, +f(0.05, 0.3).toFixed(3)], { nu: 120, nv: 220 });
} }
