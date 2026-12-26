// Second verification round. Relief fields, flowers and the radius rule are new; the triangle test comes from the
// first verifier's vbud/lib.ts (not the builder's) and is proved on planted pairs in planted.ts.
import { B, build, cross, layer, mesh, partsOf, radius, receptacle, rng, studyVeins, table, verdict } from '../vbud/lib.ts';
export { B, build, cross, layer, mesh, partsOf, radius, receptacle, rng, studyVeins, table, verdict };
const st = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
export const fadeFrom = (a: number) => (u: number, v: number) => st((v - a) / 0.06) * st((1 - v) / 0.04) * st(Math.min(u, 1 - u) / 0.03);
/** Parallel ridges, k across the pattern, turned by `turn`, sharpened by `pow`. */
export const ridges = (k: number, turn: number, pow = 4, from = 0.2) => table((u, v) => fadeFrom(from)(u, v) * Math.abs(Math.cos(Math.PI * k * (Math.cos(turn) * (u - 0.5) * 0.5 + Math.sin(turn) * v))) ** pow, 385, 769);
/** Pointed cones at random places. */
export function cones(seed: number, n = 40, r = 0.02, from = 0.2) {
  const x = rng(seed), c = Array.from({ length: n }, () => [0.06 + 0.88 * x(), from + 0.06 + (0.88 - from) * x(), 0.5 + 0.5 * x()]);
  return table((u, v) => fadeFrom(from)(u, v) * c.reduce((m, [a, b, h]) => Math.max(m, h * Math.max(0, 1 - Math.hypot((u - a) / 1.8, v - b) / r)), 0), 385, 769);
}
export const all = (q: any, chart: string, t: any, a: number, sign = 1) => partsOf(q).map((p) => layer(p, chart, t, a, sign));
export function run(name: string, q: any, layers: any[], openings: number[], o2: { told?: boolean; nu?: number; nv?: number; edge?: number } = {}) {
  const bud: any = B.makeBud(q, o2.told === false ? [] : layers);
  if (bud.status !== 'ok') return console.log(JSON.stringify({ name, refused: bud.status, issue: bud.issues[0] }));
  for (const o of openings) {
    const t = performance.now(), pose = bud.pose(o), ms = Math.round(performance.now() - t), n = bud.receptacle.vertex, e = build(q, { opening: o }) as any;
    const line: any = { name, o: +o.toFixed(3), status: pose.status, codes: pose.issues.map((i: any) => `${i.code}:${i.parts.join('+')}:${(+i.observed).toFixed(3)}`), bare: e.status, clearance: +q.clearance.toFixed(4), ms };
    try {
      const m = mesh(pose, layers, o2.nu ?? 80, o2.nv ?? 150), c = cross(m, 0.1), bareBud: any = B.makeBud(q), b0 = bareBud.pose(o), m0 = mesh(b0, [], 80, 150);
      Object.assign(line, {
        cross: c.count, who: c.names, gap: +c.gap.toFixed(4), base: receptacle(bud, pose, m), baseBare: receptacle(bareBud, b0, m0),
        r0: +radius(e.mesh.positions, n).toFixed(4), r1: +radius(pose.solution.positions, n).toFixed(4),
        growth: +(100 * (radius(pose.solution.positions, n) / radius(e.mesh.positions, n) - 1)).toFixed(2), withRelief: +(100 * (radius(m.P) / radius(m0.P) - 1)).toFixed(2),
      });
    } catch (x) { line.meshErr = String(x).slice(0, 150); }
    try { const k = verdict(pose, layers, o2.edge ?? 0.6); Object.assign(line, { checker: k.valid, pairs: k.pairs, failed: k.failed }); } catch (x) { line.checkErr = String(x).slice(0, 150); }
    console.log(JSON.stringify(line));
  }
}
