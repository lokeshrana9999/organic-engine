// Sign arithmetic for points in linear motion x(u) = (1-u) x0 + u x1, u in [0,1].
//
// All quantities are built from differences x_j - x_i, because a difference of
// two doubles is zero exactly when the doubles are equal. That keeps resting and
// coincident geometry exact in the fast path. Every sign is decided by a double
// evaluation with a forward error bound, and by BigInt integers when the bound
// cannot decide. Times are dyadic with at most 40 fractional bits, so (1-u) and
// the integer weights are exact.
//
// "Over [a,b]" results are signs of Bernstein coefficients. A polynomial lies in
// the convex hull of its Bernstein coefficients, so `lo >= 0` proves the
// polynomial is non-negative on all of [a,b], and `lo > 0` that it is positive.

import { decompose, toIntegerGrid } from './predicates.js';

const EPS = 2 ** -53;
export const TIME_BITS = 40;
const ONE = 2 ** TIME_BITS;
const ONE_BIG = 1n << BigInt(TIME_BITS);
// Each lerped difference carries at most 3 eps relative to its magnitude sum.
// Triple products: 3*3 + 6 roundings, sums of up to 3 determinants: +3. Rounded up.
const TRIPLE_BOUND = 24 * EPS;
const PAIR_BOUND = 20 * EPS;
const LINEAR_BOUND = 8 * EPS;
const MAX_POINTS = 32;

const bigSign = (b) => (b > 0n ? 1 : b < 0n ? -1 : 0);
const bigCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const bigDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export class MotionKernel {
  constructor() {
    this.x0 = new Float64Array(3 * MAX_POINTS);
    this.x1 = new Float64Array(3 * MAX_POINTS);
    this.count = 0;
    this.big = null;
    this.exactFallbacks = 0;
    // False when coordinates are so small that products could underflow; then
    // every sign goes through the exact path.
    this.filterSafe = true;
    // Results of the last "over [a,b]" call: lowest and highest coefficient sign, and
    // rigorous numeric bounds of the coefficients.
    this.lo = 0; this.hi = 0;
    this.min = 0; this.max = 0;
    this.q = [0, 0, 0]; // plain values of the coefficients of the last pairOver call
    this.d = new Float64Array(18); // three difference vectors at a, three at b
    this.m = new Float64Array(18); // componentwise magnitudes for the error bounds
  }

  reset(count = 0) { this.count = count; this.big = null; }

  load(slot, positions0, positions1, vertex) {
    const s = slot * 3, v = vertex * 3;
    for (let k = 0; k < 3; k++) { this.x0[s + k] = positions0[v + k]; this.x1[s + k] = positions1[v + k]; }
    if (slot >= this.count) this.count = slot + 1;
    this.big = null;
  }

  loadFixed(slot, p) {
    for (let k = 0; k < 3; k++) { this.x0[slot * 3 + k] = p[k]; this.x1[slot * 3 + k] = p[k]; }
    if (slot >= this.count) this.count = slot + 1;
    this.big = null;
  }

  point(i, u) {
    const s = i * 3, w = 1 - u;
    return [0, 1, 2].map((k) => (u === 0 ? this.x0[s + k] : u === 1 ? this.x1[s + k] : w * this.x0[s + k] + u * this.x1[s + k]));
  }

  /** Write x_j(u) - x_i(u) and its magnitude into slot `s` of d and m. */
  diff(i, j, u, s) {
    const { x0, x1, d, m } = this;
    const w = 1 - u, a = i * 3, b = j * 3, o = s * 3;
    for (let k = 0; k < 3; k++) {
      const p = w * (x0[b + k] - x0[a + k]), q = u * (x1[b + k] - x1[a + k]);
      d[o + k] = p + q;
      m[o + k] = Math.abs(p) + Math.abs(q);
    }
  }

  bigDiff(i, j, u) {
    if (!this.big) {
      const pts = [];
      for (let p = 0; p < this.count; p++) pts.push([this.x0[p * 3], this.x0[p * 3 + 1], this.x0[p * 3 + 2]], [this.x1[p * 3], this.x1[p * 3 + 1], this.x1[p * 3 + 2]]);
      this.big = toIntegerGrid(pts).points;
    }
    const m = BigInt(u * ONE), w = ONE_BIG - m;
    const i0 = this.big[2 * i], i1 = this.big[2 * i + 1], j0 = this.big[2 * j], j1 = this.big[2 * j + 1];
    return [0, 1, 2].map((k) => (j0[k] - i0[k]) * w + (j1[k] - i1[k]) * m);
  }

  // --- det(x_j1-x_i1, x_j2-x_i2, x_j3-x_i3) ---------------------------------

  /** Exact sign at one instant. */
  tripleAt(i1, j1, i2, j2, i3, j3, u) {
    this.diff(i1, j1, u, 0); this.diff(i2, j2, u, 1); this.diff(i3, j3, u, 2);
    if (this.filterSafe) {
      const v = det(this.d, 0, 3, 6);
      const e = TRIPLE_BOUND * permanent(this.m, 0, 3, 6);
      if (v > e) return 1;
      if (v < -e) return -1;
      if (e === 0) return 0; // every product has a factor that is exactly zero
    }
    this.exactFallbacks++;
    return bigSign(bigDot(bigCross(this.bigDiff(i1, j1, u), this.bigDiff(i2, j2, u)), this.bigDiff(i3, j3, u)));
  }

  /** Exact signs of the four Bernstein coefficients over [a,b] -> this.lo, this.hi. */
  tripleOver(i1, j1, i2, j2, i3, j3, a, b) {
    const { d, m } = this;
    this.diff(i1, j1, a, 0); this.diff(i2, j2, a, 1); this.diff(i3, j3, a, 2);
    this.diff(i1, j1, b, 3); this.diff(i2, j2, b, 4); this.diff(i3, j3, b, 5);
    let lo = 1, hi = -1, ok = this.filterSafe;
    this.min = Infinity; this.max = -Infinity;
    for (let c = 0; c < 4; c++) {
      const v = coefficient(det, d, c), e = TRIPLE_BOUND * coefficient(permanent, m, c);
      const scale = c === 1 || c === 2 ? 1 / 3 : 1;
      if ((v - e) * scale < this.min) this.min = (v - e) * scale;
      if ((v + e) * scale > this.max) this.max = (v + e) * scale;
      const s = v > e ? 1 : v < -e ? -1 : 0;
      if (s === 0 && e !== 0) ok = false;
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    if (!ok) {
      this.exactFallbacks++;
      const U = [this.bigDiff(i1, j1, a), this.bigDiff(i2, j2, a), this.bigDiff(i3, j3, a)];
      const V = [this.bigDiff(i1, j1, b), this.bigDiff(i2, j2, b), this.bigDiff(i3, j3, b)];
      const D = (x, y, z) => bigDot(bigCross(x, y), z);
      const signs = [
        D(U[0], U[1], U[2]),
        D(V[0], U[1], U[2]) + D(U[0], V[1], U[2]) + D(U[0], U[1], V[2]),
        D(U[0], V[1], V[2]) + D(V[0], U[1], V[2]) + D(V[0], V[1], U[2]),
        D(V[0], V[1], V[2]),
      ].map(bigSign);
      lo = Math.min(...signs); hi = Math.max(...signs);
    }
    this.lo = lo; this.hi = hi;
  }

  // --- w . ((x_j1-x_i1) x (x_j2-x_i2)) for a fixed vector w -----------------

  /**
   * Signs of the three Bernstein coefficients over [a,b] (a === b gives the
   * instant). Seen along w this is twice the signed area of a projected triangle.
   */
  pairOver(i1, j1, i2, j2, w, a, b) {
    const { d, m } = this;
    this.diff(i1, j1, a, 0); this.diff(i2, j2, a, 1);
    this.diff(i1, j1, b, 3); this.diff(i2, j2, b, 4);
    const aw = [Math.abs(w[0]), Math.abs(w[1]), Math.abs(w[2])];
    let lo = 1, hi = -1, ok = this.filterSafe;
    this.min = Infinity; this.max = -Infinity;
    for (let c = 0; c < 3; c++) {
      let v, p;
      if (c === 1) {
        v = (dotCross(w, d, 0, 12) + dotCross(w, d, 9, 3)) / 2;
        p = (permCross(aw, m, 0, 12) + permCross(aw, m, 9, 3)) / 2;
      } else {
        const o = c === 0 ? 0 : 9;
        v = dotCross(w, d, o, o + 3); p = permCross(aw, m, o, o + 3);
      }
      const e = PAIR_BOUND * p;
      this.q[c] = v;
      const s = v > e ? 1 : v < -e ? -1 : 0;
      if (s === 0 && e !== 0) ok = false;
      if (s < lo) lo = s;
      if (s > hi) hi = s;
      if (v - e < this.min) this.min = v - e;
      if (v + e > this.max) this.max = v + e;
    }
    if (!ok) {
      this.exactFallbacks++;
      const W = bigVector(w);
      const U1 = this.bigDiff(i1, j1, a), U2 = this.bigDiff(i2, j2, a), V1 = this.bigDiff(i1, j1, b), V2 = this.bigDiff(i2, j2, b);
      const signs = [bigDot(W, bigCross(U1, U2)), bigDot(W, bigCross(U1, V2)) + bigDot(W, bigCross(V1, U2)), bigDot(W, bigCross(V1, V2))].map(bigSign);
      lo = Math.min(...signs); hi = Math.max(...signs);
    }
    this.lo = lo; this.hi = hi;
  }

  /** Exact sign of w . (x_j - x_i) at one instant, w a fixed double vector. */
  linearAt(w, i, j, u) {
    this.diff(i, j, u, 0);
    const { d, m } = this;
    if (this.filterSafe) {
      const v = w[0] * d[0] + w[1] * d[1] + w[2] * d[2];
      const e = LINEAR_BOUND * (Math.abs(w[0]) * m[0] + Math.abs(w[1]) * m[1] + Math.abs(w[2]) * m[2]);
      if (v > e) return 1;
      if (v < -e) return -1;
      if (e === 0) return 0;
    }
    this.exactFallbacks++;
    return bigSign(bigDot(bigVector(w), this.bigDiff(i, j, u)));
  }

  /** Double approximation of (x_j1-x_i1) x (x_j2-x_i2), exact-then-rounded when nearly parallel. */
  crossAt(i1, j1, i2, j2, u) {
    this.diff(i1, j1, u, 0); this.diff(i2, j2, u, 1);
    const d = this.d;
    const n = [d[1] * d[5] - d[2] * d[4], d[2] * d[3] - d[0] * d[5], d[0] * d[4] - d[1] * d[3]];
    const sq = (x, y, z) => x * x + y * y + z * z;
    // Compared as squares: |n| > 1e-7 |a| |b|, else rounding could spoil the direction.
    const len2 = sq(n[0], n[1], n[2]);
    if (this.filterSafe && len2 > 1e-14 * sq(d[0], d[1], d[2]) * sq(d[3], d[4], d[5]) && len2 > 0) return n;
    this.exactFallbacks++;
    const N = bigCross(this.bigDiff(i1, j1, u), this.bigDiff(i2, j2, u));
    let bits = 0;
    for (const c of N) bits = Math.max(bits, (c < 0n ? -c : c).toString(16).length * 4);
    if (N[0] === 0n && N[1] === 0n && N[2] === 0n) return [0, 0, 0];
    const shift = BigInt(Math.max(0, bits - 62));
    const f = N.map((c) => Number(c >> shift));
    const l = Math.hypot(f[0], f[1], f[2]);
    return f.map((x) => x / l);
  }
}

function bigVector(w) {
  const parts = [decompose(w[0]), decompose(w[1]), decompose(w[2])];
  let e = Infinity;
  for (const [m, x] of parts) if (m !== 0n && x < e) e = x;
  return parts.map(([m, x]) => (m === 0n ? 0n : m << BigInt(x - e)));
}

function det(d, a, b, c) {
  return d[c] * (d[a + 1] * d[b + 2] - d[a + 2] * d[b + 1])
    + d[c + 1] * (d[a + 2] * d[b] - d[a] * d[b + 2])
    + d[c + 2] * (d[a] * d[b + 1] - d[a + 1] * d[b]);
}
function permanent(d, a, b, c) {
  return d[c] * (d[a + 1] * d[b + 2] + d[a + 2] * d[b + 1])
    + d[c + 1] * (d[a + 2] * d[b] + d[a] * d[b + 2])
    + d[c + 2] * (d[a] * d[b + 1] + d[a + 1] * d[b]);
}
// Bernstein coefficient c of the triple product, the inner two scaled by 3.
function coefficient(f, d, c) {
  if (c === 0) return f(d, 0, 3, 6);
  if (c === 1) return f(d, 9, 3, 6) + f(d, 0, 12, 6) + f(d, 0, 3, 15);
  if (c === 2) return f(d, 0, 12, 15) + f(d, 9, 3, 15) + f(d, 9, 12, 6);
  return f(d, 9, 12, 15);
}
function dotCross(w, d, a, b) {
  return w[0] * (d[a + 1] * d[b + 2] - d[a + 2] * d[b + 1])
    + w[1] * (d[a + 2] * d[b] - d[a] * d[b + 2])
    + w[2] * (d[a] * d[b + 1] - d[a + 1] * d[b]);
}
function permCross(w, m, a, b) {
  return w[0] * (m[a + 1] * m[b + 2] + m[a + 2] * m[b + 1])
    + w[1] * (m[a + 2] * m[b] + m[a] * m[b + 2])
    + w[2] * (m[a] * m[b + 1] + m[a + 1] * m[b]);
}
