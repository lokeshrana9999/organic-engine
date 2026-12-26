// Tries readings of "how far does this edge turn beyond what the surface beside it does" on seam edges with known answers.
import { readdirSync } from 'node:fs';
import { load, planted } from './plant.ts';
const R = 'file:///E:/projects/personal/engine/src/check/';
const { prepare, normalOf, centroidOf } = await import(R + 'prepare.ts'), { turnAt } = await import(R + 'crease.ts');
const { add, cross, dot, length, scale, sub, unit, distance } = await import(R + 'vec.ts');
const PAR = Math.cos(Math.PI / 6);
/** Signed turn at the edge, and per side the rate (deg per mm of width) at the nearest edges beside it. */
export function sides(m: any, e: any, blur: number): any {
  const along = unit(sub(m.P[e.q], m.P[e.p])), up = unit(add(normalOf(m, e.from), normalOf(m, e.to)));
  let out = unit(cross(along, up)); const o = m.P[e.p];
  if (dot(sub(centroidOf(m, e.to), o), out) < 0) out = scale(out, -1);
  const width = (t: number, p: number, q: number) => (2 * m.area[t]) / distance(m.P[p], m.P[q]);
  const res: any[] = [];
  for (const [t0, sign] of [[e.from, -1], [e.to, 1]]) {
    const seen = new Set<number>(), list: { rate: number; aside: number; w: number; turn: number }[] = [];
    for (let c = 0; c < 3; c++) { const x = m.tp[3 * t0 + c]; for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) { const a = m.fan[i]; if (seen.has(a) || m.degenerate[a]) continue; seen.add(a);
      for (let k = 0; k < 3; k++) {
        const b = m.neighbour[3 * a + k], p = m.tp[3 * a + k], q = m.tp[3 * a + (k + 1) % 3];
        if (b < 0 || m.degenerate[b] || (seen.has(b) && b < a)) continue;
        const l = distance(m.P[p], m.P[q]), cos = Math.abs(dot(unit(sub(m.P[q], m.P[p])), along));
        const mid = scale(add(m.P[p], m.P[q]), 0.5), aside = sign * dot(sub(mid, o), out);
        if (cos < PAR || aside <= Math.max(blur, l / 4)) continue;
        list.push({ rate: turnAt(m, a, b, p) / (width(a, p, q) + width(b, p, q)), aside, w: l, turn: turnAt(m, a, b, p) });
      } } }
    list.sort((x, y) => x.aside - y.aside);
    res.push(list);
  }
  return { turn: turnAt(m, e.from, e.to, e.p), from: res[0], to: res[1], wf: width(e.from, e.p, e.q), wt: width(e.to, e.p, e.q) };
}
/** Normals of triangles around each side, fitted as a line in the distance from the edge. */
export function byNormals(m: any, e: any, blur: number, want = 6): { jump: number; error: number; n: number[] } | undefined {
  const along = unit(sub(m.P[e.q], m.P[e.p])), up = unit(add(normalOf(m, e.from), normalOf(m, e.to))), o = scale(add(m.P[e.p], m.P[e.q]), 0.5);
  let out = unit(cross(along, up)); if (dot(sub(centroidOf(m, e.to), o), out) < 0) out = scale(out, -1);
  const one = (t0: number, sign: number) => {
    const list = [t0], seen = new Set([t0, e.from, e.to]);
    for (let i = 0; i < list.length && list.length < 40; i++) for (let k = 0; k < 3; k++) {
      const u = m.neighbour[3 * list[i] + k]; if (u < 0 || seen.has(u) || m.degenerate[u]) continue; seen.add(u);
      if (sign * dot(sub(centroidOf(m, u), o), out) <= 0) continue; list.push(u);
    }
    const pts = list.map((t) => { const d = sub(centroidOf(m, t), o), n = normalOf(m, t), x = dot(d, out), z = dot(d, up); return { s: Math.sign(x) * Math.hypot(x, z), y: dot(d, along), a: Math.atan2(dot(n, out), dot(n, up)) * 180 / Math.PI, w: m.area[t] }; });
    pts.sort((x, y) => Math.hypot(x.s, x.y) - Math.hypot(y.s, y.y)); const use = pts.slice(0, want); if (use.length < 4) return undefined;
    const h = Math.max(...use.map((p) => Math.abs(p.s))), A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (const p of use) { const r = [1, p.s / h, p.y / h, p.a], w = p.w; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) A[i][j] += w * r[i] * r[j]; }
    const S = use.reduce((x, p) => x + p.w, 0); for (let i = 1; i < 3; i++) A[i][i] += 1e-4 * S;
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = 0; j < 4; j++) A[r][j] -= f * A[c][j]; }
    const x = [0, 1, 2].map((i) => A[i][3] / A[i][i]); const rms = Math.sqrt(use.reduce((q, p) => q + p.w * (x[0] + x[1] * p.s / h + x[2] * p.y / h - p.a) ** 2, 0) / S);
    return { a: x[0], k: x[1], rms };
  };
  const f = one(e.from, -1), t = one(e.to, 1); if (!f || !t) return undefined;
  return { jump: Math.abs(t.a - f.a), error: f.rms + t.rms, n: [f.k, t.k] };
}
if (process.argv[1].endsWith('steady.ts')) {
  const q = (l: number[], x: number) => l.sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(x * l.length))]?.toFixed(1);
  for (const k of ['0.5', '0.35', '0.25', '0.17', '0.12']) for (const way of ['kept', 'cut']) for (const kink of [0, 8, 12]) {
    const A: number[] = [], B: number[] = [], C: number[] = [], E: number[] = [], P: number[] = []; let passN = 0, passS = 0, n = 0;
    for (const f of readdirSync(new URL('./fillets/', import.meta.url)).filter((f) => f.endsWith(`_${way}_${k}.bin`)).filter((_, i) => i % 5 === 0)) {
      const d = load(new URL('./fillets/' + f, import.meta.url).pathname.slice(1)), s = planted(d.subject, kink, 0.5 * d.fillet), m = prepare(s.mesh), blur = 0.02 * s.joins[0].radius;
      for (let t = 0; t < m.nt; t++) for (let c = 0; c < 3; c++) {
        const u = m.neighbour[3 * t + c]; if (u < 0 || m.part[t] >= m.part[u]) continue;
        const e = { from: t, to: u, p: m.tp[3 * t + c], q: m.tp[3 * t + (c + 1) % 3] }, x = sides(m, e, blur); n++;
        P.push(Math.abs(x.turn));
        if (x.from.length && x.to.length) { const sg = Math.sign(x.turn), rf = x.from[0].rate * sg, rt = x.to[0].rate * sg, half = rf * x.wf + rt * x.wt, ex = Math.abs(Math.abs(x.turn) - half); A.push(ex); if (ex + 0.25 * Math.abs(half) <= 5) passS++; }
        const b = byNormals(m, e, blur); if (b) { B.push(b.jump); E.push(b.error); if (b.jump + 1.5 * b.error <= 5) passN++; }
      }
    }
    console.log(`k ${k} ${way} kink ${kink} edges ${n}: plain med ${q(P, .5)} p95 ${q(P, .95)} | rows excess p5 ${q(A, .05)} med ${q(A, .5)} p95 ${q(A, .95)} max ${q(A, 1)} pass ${(100 * passS / n).toFixed(0)}% | normals jump p5 ${q(B, .05)} med ${q(B, .5)} p95 ${q(B, .95)} max ${q(B, 1)} err med ${q(E, .5)} pass ${(100 * passN / n).toFixed(0)}%`);
  }
}
