// Independent verifier's kit: own relief fields, own mesh from carrier.evaluate, own triangle tests.
import { bakeShadingDetail, defaultFixture, defaultRequest as leafRequest } from 'file:///E:/projects/personal/engine/vendor/study/botanical/core/index.js';
import { build } from 'file:///E:/projects/personal/engine/vendor/study/bud/core/index.js';
import { check } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { applyRelief, assemble, surfaceLookup } from 'file:///E:/projects/personal/engine/src/mesh/index.ts';
import * as B from 'file:///E:/projects/personal/engine/src/solvers/bud/index.ts';
export { B, build };

export type F = (u: number, v: number) => number;
const st = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
/** 0 at the rim and on the first 20% of the length. */
export const fade: F = (u, v) => st((v - 0.2) / 0.08) * st((1 - v) / 0.04) * st(Math.min(u, 1 - u) / 0.03);

export function table(f: F, nu = 256, nv = 512) {
  const g = new Float64Array(nu * nv); let max = 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const x = f(i / (nu - 1), j / (nv - 1)); g[j * nu + i] = x; max = Math.max(max, Math.abs(x)); }
  return { g, nu, nv, max };
}
type T = ReturnType<typeof table>;
/** A detail layer from a table. Height scaled so its largest |h| is `amp`. Bound = largest table value around the region. */
export function layer(part: string, chart: string, t: T, amp: number, sign = 1): any {
  const k = t.max ? amp / t.max : 0, { g, nu, nv } = t;
  const h = (u: number, v: number) => {
    const x = Math.min(1, Math.max(0, u)) * (nu - 1), y = Math.min(1, Math.max(0, v)) * (nv - 1), i = Math.min(nu - 2, Math.floor(x)), j = Math.min(nv - 2, Math.floor(y)), a = x - i, b = y - j, o = j * nu + i;
    return sign * k * ((1 - b) * ((1 - a) * g[o] + a * g[o + 1]) + b * ((1 - a) * g[o + nu] + a * g[o + nu + 1]));
  };
  return {
    id: `x-${part}-${chart}-${sign}`, part, wavelength: 1,
    height: (c: string, u: number, v: number) => c !== chart ? { h: 0, slope: [0, 0] } : { h: h(u, v), slope: [(h(u + 1e-5, v) - h(u - 1e-5, v)) / 2e-5, (h(u, v + 1e-5) - h(u, v - 1e-5)) / 2e-5] },
    bound: (r: any) => {
      if (r.chart !== chart || !k) return 0;
      let m = 0;
      for (let j = Math.floor(r.v[0] * (nv - 1)); j <= Math.ceil(r.v[1] * (nv - 1)); j++) for (let i = Math.floor(r.u[0] * (nu - 1)); i <= Math.ceil(r.u[1] * (nu - 1)); i++) m = Math.max(m, Math.abs(g[j * nu + i]));
      return m * k * (1 + 1e-12);
    },
  };
}

let study: T | undefined;
/** The study's vein field, cut smoothly near the base and rim. */
export function studyVeins(): T {
  if (study) return study;
  const r = leafRequest(); r.layers = r.layers.filter((l: any) => l.type === 'veins'); for (const l of r.layers) l.carrier = 'shading';
  const NU = 512, NV = 128, b = bakeShadingDetail(r, defaultFixture(), { nu: NU, nv: NV }) as any;
  return study = table((u, v) => {
    const q = 2 * u - 1, g = q >= 0 ? b.left : b.right, x = v * (NU - 1), y = Math.abs(q) * (NV - 1), i = Math.min(NU - 2, Math.floor(x)), j = Math.min(NV - 2, Math.floor(y)), a = x - i, c = y - j, o = j * NU + i;
    return fade(u, v) * ((1 - c) * ((1 - a) * g[o] + a * g[o + 1]) + c * ((1 - a) * g[o + NU] + a * g[o + NU + 1]));
  }, 257, 512);
}
/** My own veins: midrib and n side veins a side, all at full or `side` height. Widths in shares. */
export const ownVeins = (n = 7, side = 0.6, wide = 0.02, lean = 0.25): T => table((u, v) => {
  const q = Math.abs(2 * u - 1); let h = Math.exp(-((q / wide / 2) ** 2));
  for (let i = 0; i < n; i++) { const c = 0.22 + (0.62 * i) / n + lean * q; h = Math.max(h, side * (1 - 0.5 * q) * Math.exp(-(((v - c) / wide) ** 2))); }
  return h * fade(u, v);
}, 257, 512);
export const plateau = (): T => table(fade);
export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Random round bumps. */
export function bumps(seed: number, n = 25, r = 0.04): T {
  const x = rng(seed), c = Array.from({ length: n }, () => [x(), 0.25 + 0.7 * x(), 0.4 + 0.6 * x()]);
  return table((u, v) => fade(u, v) * c.reduce((m, [a, b, h]) => Math.max(m, h * Math.exp(-(((u - a) / r / 1.6) ** 2) - (((v - b) / r) ** 2))), 0));
}
export const partsOf = (q: any): string[] => q.rings.flatMap((r: any) => Array.from({ length: r.count }, (_, i) => `${r.id}P${i}`));

export interface Tris { P: Float64Array; I: Int32Array; own: Int32Array; free: Uint8Array }
/** My mesh of a pose: regular grids over front, back and rim, pushed out along the normal by the layers' heights. */
export function mesh(pose: any, layers: any[], nu = 60, nv = 110): Tris {
  const P: number[] = [], I: number[] = [], own: number[] = [], free: number[] = [];
  pose.carriers.forEach((c: any, k: number) => {
    const mine = layers.filter((l) => l.part === c.part);
    for (const chart of ['front', 'back', 'rim']) {
      const a = chart === 'rim' ? 2 * nv + 2 * 16 : nu, b = chart === 'rim' ? 4 : nv, base = P.length / 3, held: number[] = [];
      for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) {
        const u = i / a, v = j / b, s = c.evaluate(chart, u, v); let h = 0;
        for (const l of mine) h += l.height(chart, u, v).h;
        P.push(s.point[0] + h * s.normal[0], s.point[1] + h * s.normal[1], s.point[2] + h * s.normal[2]);
        held.push(c.held(chart, u, v));
      }
      for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) {
        const o = j * (a + 1) + i, q = o + a + 1;
        for (const t of [[o, o + 1, q + 1], [o, q + 1, q]]) { I.push(...t.map((x) => x + base)); own.push(k); free.push(+t.every((x) => held[x] < 0.999)); }
      }
    }
  });
  return { P: Float64Array.from(P), I: Int32Array.from(I), own: Int32Array.from(own), free: Uint8Array.from(free) };
}

const segTri = (P: Float64Array, a: number, b: number, p: number, q: number, r: number): boolean => {
  const vol = (i: number, j: number, k: number, l: number) => {
    const ax = P[j] - P[i], ay = P[j + 1] - P[i + 1], az = P[j + 2] - P[i + 2], bx = P[k] - P[i], by = P[k + 1] - P[i + 1], bz = P[k + 2] - P[i + 2], cx = P[l] - P[i], cy = P[l + 1] - P[i + 1], cz = P[l + 2] - P[i + 2];
    return ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  };
  const s = vol(a, p, q, r), t = vol(b, p, q, r);
  if (s * t > 0 || (s === 0 && t === 0)) return false;
  const x = vol(a, b, p, q), y = vol(a, b, q, r), z = vol(a, b, r, p);
  return (x >= 0 && y >= 0 && z >= 0) || (x <= 0 && y <= 0 && z <= 0);
};
const triTri = (P: Float64Array, a: number[], b: number[]) => {
  for (let i = 0; i < 3; i++) if (segTri(P, a[i], a[(i + 1) % 3], b[0], b[1], b[2]) || segTri(P, b[i], b[(i + 1) % 3], a[0], a[1], a[2])) return true;
  return false;
};
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function segSeg(P: Float64Array, a: number, b: number, c: number, d: number): number {
  let A = 0, E = 0, f = 0, cc = 0, bb = 0;
  for (let k = 0; k < 3; k++) { const x = P[b + k] - P[a + k], y = P[d + k] - P[c + k], r = P[a + k] - P[c + k]; A += x * x; E += y * y; f += y * r; cc += x * r; bb += x * y; }
  const D = A * E - bb * bb; let s = D > 1e-18 ? clamp((bb * f - cc * E) / D) : 0, t = (bb * s + f) / E;
  if (t < 0) { t = 0; s = clamp(-cc / A); } else if (t > 1) { t = 1; s = clamp((bb - cc) / A); }
  if (!(A > 1e-18 && E > 1e-18)) return Infinity;
  let q = 0; for (let k = 0; k < 3; k++) q += (P[a + k] + s * (P[b + k] - P[a + k]) - P[c + k] - t * (P[d + k] - P[c + k])) ** 2;
  return Math.sqrt(q);
}
/** Distance of a point from a triangle's face where it projects inside; edges are covered by segSeg. */
function ptFace(P: Float64Array, p: number, a: number, b: number, c: number): number {
  const u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]), w = [0, 1, 2].map((k) => P[p + k] - P[a + k]);
  const d = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], uu = d(u, u), vv = d(v, v), uv = d(u, v), uw = d(u, w), vw = d(v, w), D = uu * vv - uv * uv;
  if (D < 1e-20) return Infinity;
  const s = (vv * uw - uv * vw) / D, t = (uu * vw - uv * uw) / D;
  if (s < 0 || t < 0 || s + t > 1) return Infinity;
  return Math.hypot(...[0, 1, 2].map((k) => w[k] - s * u[k] - t * v[k]));
}
/** Crossing pairs between triangles of different owners, and the smallest gap up to `reach`. */
export function cross(m: { P: Float64Array; I: Int32Array; own: Int32Array }, reach = 0, use: (t: number) => boolean = () => true, pair: (a: number, b: number) => boolean = () => true) {
  const { P, I, own } = m, n = own.length, cell = 0.9, map = new Map<number, number[]>(), lo = new Float64Array(3 * n), hi = new Float64Array(3 * n), H = 2048;
  for (let t = 0; t < n; t++) { if (!use(t)) continue;
    for (let k = 0; k < 3; k++) { const a = P[3 * I[3 * t] + k], b = P[3 * I[3 * t + 1] + k], c = P[3 * I[3 * t + 2] + k]; lo[3 * t + k] = Math.min(a, b, c) - reach / 2; hi[3 * t + k] = Math.max(a, b, c) + reach / 2; }
    const f = (x: number) => Math.floor(x / cell) + 1024;
    for (let x = f(lo[3 * t]); x <= f(hi[3 * t]); x++) for (let y = f(lo[3 * t + 1]); y <= f(hi[3 * t + 1]); y++) for (let z = f(lo[3 * t + 2]); z <= f(hi[3 * t + 2]); z++) {
      const key = (x * H + y) * H + z, l = map.get(key); if (l) l.push(t); else map.set(key, [t]);
    }
  }
  let count = 0, gap = Infinity; const names = new Map<string, number>(); let at: number[] = [];
  for (const [key, l] of map) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const a = l[i], b = l[j]; if (own[a] === own[b] || !pair(own[a], own[b])) continue;
    let home = 0, off = false;
    for (let k = 0; k < 3; k++) { const x = Math.max(lo[3 * a + k], lo[3 * b + k]); if (x > Math.min(hi[3 * a + k], hi[3 * b + k])) { off = true; break; } home = home * H + Math.floor(x / cell) + 1024; }
    if (off || home !== key) continue;
    const A = [0, 1, 2].map((k) => 3 * I[3 * a + k]), C = [0, 1, 2].map((k) => 3 * I[3 * b + k]);
    if (triTri(P, A, C)) { count++; gap = 0; const nm = `${Math.min(own[a], own[b])}-${Math.max(own[a], own[b])}`; names.set(nm, (names.get(nm) ?? 0) + 1); if (!at.length) at = [P[A[0]], P[A[0] + 1], P[A[0] + 2]]; }
    else if (reach && gap > 0) {
      for (let p = 0; p < 3; p++) { gap = Math.min(gap, ptFace(P, A[p], C[0], C[1], C[2]), ptFace(P, C[p], A[0], A[1], A[2])); for (let q = 0; q < 3; q++) gap = Math.min(gap, segSeg(P, A[p], A[(p + 1) % 3], C[q], C[(q + 1) % 3])); }
    }
  }
  return { count, gap, at, names: [...names].map(([k, v]) => `${k}:${v}`).slice(0, 5) };
}
export const radius = (P: ArrayLike<number>, n = P.length / 3) => { let r = 0; for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(P[3 * i], P[3 * i + 1])); return r; };

/** Petals against the receptacle, leaving out the attachment strips. */
export function receptacle(bud: any, pose: any, m: Tris) {
  const n = m.P.length / 3, S = pose.solution.positions, P = new Float64Array(m.P.length + S.length); P.set(m.P); P.set(S, m.P.length);
  const extra = Array.from(bud.indices.subarray(3 * bud.receptacle.triangle) as Uint32Array, (v) => v + n);
  const I = Int32Array.from([...m.I, ...extra]), own = Int32Array.from([...m.own, ...Array(extra.length / 3).fill(999)]);
  return cross({ P, I, own }, 0, (t) => t >= m.own.length || !!m.free[t], (a, b) => (a === 999) !== (b === 999)).count;
}
/** The project's own checker on the project's own mesh. */
export function verdict(pose: any, layers: any[], edge: number) {
  const parts = pose.carriers.map((c: any) => { let q = c.tessellate(edge); for (const l of layers) if (l.part === c.part) { const r = applyRelief(q, l, c); if (r.status !== 'ok') return { refused: r.issues[0].code }; q = r.mesh; } return q; });
  const bad = parts.find((p: any) => p.refused); if (bad) return { valid: false, failed: [bad.refused], pairs: -1, radius: NaN };
  const w = assemble(parts); if (w.status !== 'ok') return { valid: false, failed: ['assemble'], pairs: -1, radius: NaN };
  const r = check({ mesh: w.mesh, contacts: [], joins: [], resolve: surfaceLookup(pose.carriers, layers) } as any);
  return { valid: r.valid, failed: r.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i) => `${i.name}:${i.outcome}:${i.issues[0]?.code}:${i.issues[0]?.parts?.join('+')}`), pairs: r.items.find((i) => i.name === 'self-crossing')!.measured.crossingPairs, radius: radius(w.mesh.positions) };
}
