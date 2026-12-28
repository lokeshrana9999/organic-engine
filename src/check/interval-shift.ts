// How far things get from each other during a piece of time, from the control points of their paths alone.
import type { Vec3 } from '../contract/types.ts';
import { cross, dot, lerp, scale, sub } from './vec.ts';

/** One coordinate of a cubic, taken three times: at (a, a, a), (a, a, b), (a, b, b) and (b, b, b) these are its control points on [a, b]. */
export function blossom(p0: number, p1: number, p2: number, p3: number, r: number, s: number, t: number): number {
  const a = p0 + r * (p1 - p0), b = p1 + r * (p2 - p1), c = p2 + r * (p3 - p2), d = a + s * (b - a), e = b + s * (c - b);
  return d + t * (e - d);
}

/** The shortest way from one triangle to another. */
export function between(a: readonly Vec3[], b: readonly Vec3[]): Vec3 {
  let best: Vec3 = [0, 0, 0], least = Infinity;
  const offer = (d: Vec3): void => { const q = dot(d, d); if (q < least) { least = q; best = d; } };
  const clamp = (x: number): number => Math.min(1, Math.max(0, x));
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const p = a[i], q = b[j], u = sub(a[(i + 1) % 3], p), v = sub(b[(j + 1) % 3], q), r = sub(p, q), uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), ur = dot(u, r), vr = dot(v, r), den = uu * vv - uv * uv;
    let s = den > 1e-14 * uu * vv ? clamp((uv * vr - vv * ur) / den) : 0;
    const t = clamp((uv * s + vr) / (vv || 1));
    s = clamp((uv * t - ur) / (uu || 1));
    offer([q[0] + t * v[0] - p[0] - s * u[0], q[1] + t * v[1] - p[1] - s * u[1], q[2] + t * v[2] - p[2] - s * u[2]]);
  }
  for (const [x, y, sign] of [[a, b, 1], [b, a, -1]] as const) {
    const n = cross(sub(y[1], y[0]), sub(y[2], y[0])), nn = dot(n, n);
    if (!(nn > 0)) continue;
    for (const p of x) if ([0, 1, 2].every((k) => dot(cross(sub(y[(k + 1) % 3], y[k]), sub(p, y[k])), n) >= 0)) offer(scale(n, (sign * dot(sub(y[0], p), n)) / nn));
  }
  return best;
}

/** What a triangle and points near it do during a piece of time. */
export class Shift {
  private readonly c: readonly Float64Array[];
  private readonly indices: Uint32Array;
  private readonly a: number;
  private readonly b: number;
  private readonly ways = new Map<number, Vec3[]>();
  private readonly frames = new Map<number, { e: Vec3[]; n: Vec3[]; m: Vec3[]; le: [number, number]; ln: [number, number]; mid: [Vec3, Vec3, Vec3] }>();
  constructor(c: readonly Float64Array[], indices: Uint32Array, a: number, b: number) { this.c = c; this.indices = indices; this.a = a; this.b = b; }
  way(v: number): Vec3[] {
    let w = this.ways.get(v);
    if (!w) {
      const [p, q, r, s] = this.c, { a, b } = this, at = (x: number, y: number, z: number): Vec3 => [0, 1, 2].map((k) => blossom(p[3 * v + k], q[3 * v + k], r[3 * v + k], s[3 * v + k], x, y, z)) as unknown as Vec3;
      this.ways.set(v, (w = [at(a, a, a), at(a, a, b), at(a, b, b), at(b, b, b)]));
    }
    return w;
  }
  private from(v: number, w: number): Vec3[] { const [p, q] = [this.way(v), this.way(w)]; return q.map((x, i) => sub(x, p[i])); }
  frame(t: number) {
    let f = this.frames.get(t);
    if (!f) {
      const [i, j, k] = [this.indices[3 * t], this.indices[3 * t + 1], this.indices[3 * t + 2]], e = this.from(i, j), n = crossed(e, this.from(i, k)), m = crossed(n, e), long = (w: readonly Vec3[]): [number, number] => { const c = dotted(w, w); return [Math.sqrt(Math.max(0, Math.min(...c))), Math.sqrt(Math.max(...c))]; };
      this.frames.set(t, (f = { e, n, m, le: long(e), ln: long(n), mid: [middle(e), middle(n), middle(m)] }));
    }
    return f;
  }
  /** How far a point can get from where it is in the middle of the piece, seen from a triangle: along its face and square to it. */
  of(v: number, t: number): [along: number, square: number] {
    const f = this.frame(t), r = this.from(this.indices[3 * t], v), at = middle(r);
    if (!(f.le[0] > 0) || !(f.ln[0] > 0)) return [Infinity, Infinity];
    const one = (axis: readonly Vec3[], mid: Vec3, [lo, hi]: [number, number]): number => {
      const c = dotted(axis, r), least = Math.min(...c), most = Math.max(...c), was = dot(mid, at) / Math.hypot(...mid);
      return Math.max(Math.max(most / lo, most / hi) - was, was - Math.min(least / lo, least / hi), 0);
    };
    const { e, n, m, le, ln, mid } = f;
    return [Math.hypot(one(e, mid[0], le), one(m, mid[2], [ln[0] * le[0], ln[1] * le[1]])), one(n, mid[1], ln)];
  }
  /** Whether two triangles face each other within an angle, by its cosine, all through the piece. */
  facing(t: number, u: number, cos: number): boolean {
    const [f, g] = [this.frame(t), this.frame(u)];
    return Math.max(...dotted(f.n, g.n)) <= -cos * f.ln[1] * g.ln[1];
  }
}
/** The middle of a curve by its control points. */
export function middle(w: readonly Vec3[]): Vec3 {
  let p = [...w];
  while (p.length > 1) p = p.slice(1).map((x, i) => lerp(p[i], x, 0.5));
  return p[0];
}

// ---------------------------------------------------------------- polynomials by their control values

const CHOOSE = Array.from({ length: 13 }, (_, n) => { const row = [1]; for (let k = 0; k < n; k++) row.push((row[k] * (n - k)) / (k + 1)); return row; });
/** Control values of the sum of products of coordinates. */
export function dotted(a: readonly Vec3[], b: readonly Vec3[]): number[] {
  const m = a.length - 1, n = b.length - 1, out = new Array<number>(m + n + 1).fill(0);
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) out[i + j] += ((CHOOSE[m][i] * CHOOSE[n][j]) / CHOOSE[m + n][i + j]) * dot(a[i], b[j]);
  return out;
}
export function crossed(a: readonly Vec3[], b: readonly Vec3[]): Vec3[] {
  const m = a.length - 1, n = b.length - 1, out = Array.from({ length: m + n + 1 }, () => [0, 0, 0]);
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) { const c = cross(a[i], b[j]), w = (CHOOSE[m][i] * CHOOSE[n][j]) / CHOOSE[m + n][i + j]; for (let k = 0; k < 3; k++) out[i + j][k] += w * c[k]; }
  return out as unknown as Vec3[];
}
