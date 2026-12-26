// Timeline of one triangle pair in linear motion.
//
// `PairSolver.solve(i, j)` splits u in [0,1] into pieces and returns the pieces that
// are not certified clear. Certificates used, all valid for every instant of a piece:
//
//  clear        A fixed direction n with n.(p - q) > margin for all vertex pairs at both
//               ends. n.(p(u) - q(u)) is linear in u, so it holds in between.
//  non-crossing The same with >= 0 (exact signs), or a moving direction (a face normal or
//               the cross product of two edges) whose non-negative Bernstein coefficients
//               prove weak separation while the direction is proven non-zero.
//  crossing     Exact at one instant: no plane weakly separates the triangles (all 11
//               candidate axes fail) and the overlap is deeper than the numeric floor. Or a
//               pass-through: a vertex, edge or sheet changes sides while its projection
//               stays strictly inside, so by continuity it met the other triangle.
//
// Everything else ends up `unresolved`.

import { separatingDirection } from './ccd-minnorm.js';

const EVENT_WIDTH = 2 ** -20;   // width of onset and release brackets
const TOUCH_WIDTH = 2 ** -26;   // how far certified non-crossing pieces are split in search of a touch
const BAND_WIDTH = 2 ** -12;    // with an uncertainty band finer times carry no information
const SEARCH_WIDTH = 2 ** -32;  // how far an uncertified piece between separated ends is split
const NARROW = 2 ** -9;         // an uncertified sliver this short may join the event next to it
const COARSE = 2 ** -10;        // stop splitting between two contacts or two crossings
const BUDGET = 4000;            // pieces per pair

// Split time near the middle on a grid tied to the piece's own width. This keeps every
// time within the kernel's 40 fractional bits, also after a piece was cut off centre.
function splitTime(a, b) {
  const grid = 2 ** (Math.floor(Math.log2(b - a)) - 2);
  return Math.round((a + b) / 2 / grid) * grid;
}

const NEXT = [1, 2, 0, 4, 5, 3];
const OPPOSITE = [2, 0, 1, 5, 3, 4]; // vertex opposite the edge (k, NEXT[k])

// --- candidate axes -------------------------------------------------------
// Axis 0: normal of A, 1: normal of B, 2+3a+b: edge a of A x edge b of B.
// AXIS_VALUES lists triple products that are all >= 0 when A is on the axis' positive side.
const AXIS_VALUES = [];
AXIS_VALUES.push([3, 4, 5].map((j) => [0, 1, 0, 2, j, 0]));
AXIS_VALUES.push([0, 1, 2].map((i) => [3, 4, 3, 5, 3, i]));
for (let a = 0; a < 3; a++) for (let b = 3; b < 6; b++) {
  const e = [a, NEXT[a], b, NEXT[b]];
  AXIS_VALUES.push([[...e, b, a], [...e, a, OPPOSITE[a]], [...e, OPPOSITE[b], b]]);
}

// --- contact features -----------------------------------------------------
// 0..5: vertex in the other face, 6..14: edge a x edge b, 15: fold about a shared edge.
// With one shared vertex (slots 0 and 3) the vertex features act on rays from it.
const FEATURE_DET = [];
for (let i = 0; i < 3; i++) FEATURE_DET.push([3, 4, 3, 5, 3, i]);
for (let j = 3; j < 6; j++) FEATURE_DET.push([0, 1, 0, 2, 0, j]);
for (let a = 0; a < 3; a++) for (let b = 3; b < 6; b++) FEATURE_DET.push([a, NEXT[a], b, NEXT[b], b, a]);
FEATURE_DET.push([0, 1, 0, 2, 0, 5]);
const FEATURES = [
  Array.from({ length: 15 }, (_, k) => k), // no shared vertex
  [1, 2, 4, 5],                            // one shared vertex
  [15],                                    // shared edge
];

// Math.hypot guards against overflow and is slow; coordinates that large go another way.
const norm3 = (v, o) => Math.sqrt(v[o] * v[o] + v[o + 1] * v[o + 1] + v[o + 2] * v[o + 2]);
const members = (mask, base) => [0, 1, 2].filter((k) => mask & (1 << k)).map((k) => k + base);
const FAULT_RANK = { neutral: 0, 'allowed-contact': 1, unresolved: 2, 'invalid-coincidence': 3, crossing: 4 };

export class PairSolver {
  /**
   * ctx: { kernel, positions0, positions1, indices, directions, floor, band, bandCode,
   *        rule(i, j) -> { allowed, hinge }, edgeTriangles(v, w) -> triangle ids }
   * `band` is the largest change of any vertex difference that is not described by the
   * linear motion: 2*(deviation + measurement tolerance).
   */
  constructor(ctx) {
    Object.assign(this, ctx);
    this.vectors = new Float64Array(18 * 3);
    this.scaled = new Float64Array(18 * 3);
    this.n = [0, 0, 0];
    this.hint = null;
    this.instants = new Map();
    this.pieces = [];
    this.stats = { solved: 0, pieces: 0, clearFirstTry: 0 };
  }

  solve(i, j) {
    this.stats.solved++;
    if (!this.setup(i, j)) return this.constantPair();
    if (this.clearOver(0, 1)) { this.stats.clearFirstTry++; return null; }
    this.budget = BUDGET;
    this.guesses = 6;
    this.refine(0, 1, null);
    this.stats.pieces += this.pieces.length;
    return this.assemble();
  }

  /** Load the pair with shared vertices in fixed slots. Returns false when all three are shared. */
  setup(i, j) {
    const { indices, kernel } = this;
    let A = [indices[3 * i], indices[3 * i + 1], indices[3 * i + 2]];
    let B = [indices[3 * j], indices[3 * j + 1], indices[3 * j + 2]];
    const shared = A.filter((v, k) => B.includes(v) && A.indexOf(v) === k);
    this.i = i; this.j = j;
    this.adjacency = shared.length;
    const rotate = (T, k) => [T[k], T[(k + 1) % 3], T[(k + 2) % 3]];
    if (shared.length === 1) { A = rotate(A, A.indexOf(shared[0])); B = rotate(B, B.indexOf(shared[0])); }
    if (shared.length === 2) {
      A = rotate(A, (A.findIndex((v) => !B.includes(v)) + 1) % 3);
      B = rotate(B, (B.findIndex((v) => !A.includes(v)) + 1) % 3);
    }
    this.vertices = [...A, ...B];
    this.instants.clear();
    this.pieces.length = 0;
    this.hint = null;
    if (shared.length === 3) return false;
    kernel.reset();
    for (let k = 0; k < 6; k++) kernel.load(k, this.positions0, this.positions1, this.vertices[k]);
    this.features = FEATURES[shared.length];
    return true;
  }

  /** Two triangles on the same three vertices coincide all the time. */
  constantPair() {
    const [a, b, c, d, e, f] = this.vertices;
    const same = (d === a && e === b) || (d === b && e === c) || (d === c && e === a);
    const { hinge } = this.rule(this.i, this.j);
    const ok = hinge && !same;
    const seg = { a: 0, b: 1, state: ok ? 'allowed-contact' : 'invalid-coincidence', code: same ? 'duplicate-same-orientation' : ok ? 'contact' : 'adjacent-inversion', first: 0, last: 1, feature: null };
    return { segments: [seg], events: [], vertices: [a, b, c, d, e, f] };
  }

  // --- separation -----------------------------------------------------------

  /** Certify that the closed triangles share nothing but their shared vertices on [a,b]. */
  clearOver(a, b) {
    return this.adjacency === 2 ? this.unfoldedOver(a, b) : this.separatedOver(a, b);
  }

  // Direction n with n.v > margin for all difference vectors v at both ends. With one
  // shared vertex the vectors are the edges leaving it: A's cone and B's cone then lie
  // strictly on opposite sides and meet in the apex only.
  separatedOver(a, b) {
    const { kernel, vectors: V, scaled: W, adjacency } = this;
    const { d, m } = kernel;
    const margin = this.band + this.floor;
    let c = 0, target = margin;
    const err = this.err ??= new Float64Array(18 * 3);
    const add = (i, j, u) => {
      kernel.diff(i, j, u, 0);
      for (let k = 0; k < 3; k++) { V[c * 3 + k] = d[k]; err[c * 3 + k] = m[k]; }
      c++;
    };
    const ends = a === b ? 1 : 2;
    for (let e = 0; e < ends; e++) {
      const u = e ? b : a;
      if (adjacency === 1) { add(0, 1, u); add(0, 2, u); add(4, 3, u); add(5, 3, u); }
      else for (let i = 0; i < 3; i++) for (let j = 3; j < 6; j++) add(j, i, u);
    }
    let X = V;
    if (adjacency === 1) { // normalise, so that short edges do not dominate the search
      X = W; target = 0;
      for (let k = 0; k < c; k++) {
        const len = norm3(V, k * 3);
        if (!(len > margin)) return false;
        for (let q = 0; q < 3; q++) W[k * 3 + q] = V[k * 3 + q] / len;
        target = Math.max(target, margin / len);
      }
    }
    const n = this.n;
    if (!(separatingDirection(X, c, target, n, this.hint) > target)) return false;
    // n is unit up to rounding; the margin includes the floor, which dwarfs that error.
    for (let k = 0, o = 0; k < c; k++, o += 3) {
      const s = n[0] * V[o] + n[1] * V[o + 1] + n[2] * V[o + 2];
      const e = 2 ** -49 * (Math.abs(n[0]) * err[o] + Math.abs(n[1]) * err[o + 1] + Math.abs(n[2]) * err[o + 2]);
      if (!(s - e > margin)) return false;
    }
    (this.hint ??= [0, 0, 0]).splice(0, 3, n[0], n[1], n[2]);
    return true;
  }

  // Tangential approach: the best direction turns faster than the gap opens, so fixed
  // directions would need very many pieces. Try the moving candidate axes. Strict values
  // leave only the shared vertex in common (two edges through it lie in the plane, but
  // are not parallel because the opposite vertices are strictly off it).
  separatedByMovingAxis(a, b) {
    const { kernel } = this;
    const { m } = kernel;
    const mask = this.maskAt(a) & this.maskAt(b);
    const margin = this.band + this.floor;
    for (let k = 0; k < 11; k++) for (let q = 0; q < 2; q++) {
      if (!(mask & (1 << (2 * k + q)))) continue;
      const strict = (v, i) => {
        if (this.adjacency === 1) {
          if (k < 2 && i === 0) return true; // the shared vertex itself
          if (k >= 2 && i === 0) { // both edges must leave the shared vertex
            const { vertices: V } = this;
            return [v[0], v[1]].some((x) => V[x] === V[0]) && [v[2], v[3]].some((x) => V[x] === V[0]);
          }
        } else if (k >= 2 && i > 0) { // only the gap between the edges has to be strict
          kernel.tripleOver(...v, a, b);
          return q ? kernel.hi <= 0 : kernel.lo >= 0;
        }
        kernel.tripleOver(...v, a, b);
        const L1 = Math.max(norm3(m, 0), norm3(m, 9));
        const L2 = Math.max(norm3(m, 3), norm3(m, 12));
        return (q ? -kernel.max : kernel.min) > margin * L1 * L2 * (1 + 1e-9);
      };
      if (AXIS_VALUES[k].every(strict)) return true;
    }
    return false;
  }

  // Triangles on a common edge overlap only when folded shut, i.e. when their normals
  // about the edge are exactly opposite. A direction with positive product with both
  // normals all the time excludes that. Each normal is a quadratic in u and lies in the
  // cone of its Bernstein coefficients.
  unfoldedOver(a, b) {
    const { kernel, vectors: V } = this;
    const { d, m } = kernel;
    const mg = this.band + this.floor;
    let c = 0, target = 0;
    for (const [opp, s] of [[2, 1], [5, -1]]) {
      kernel.diff(0, 1, a, 0); kernel.diff(0, opp, a, 1); kernel.diff(0, 1, b, 3); kernel.diff(0, opp, b, 4);
      const L = Math.max(norm3(m, 0), norm3(m, 9))
        + Math.max(norm3(m, 3), norm3(m, 12));
      const slack = mg * L + mg * mg + 2 ** -48 * L * L;
      for (let k = 0; k < 3; k++) {
        const x = (k + 1) % 3, y = (k + 2) % 3;
        V[c * 3 + k] = s * (d[x] * d[3 + y] - d[y] * d[3 + x]);
        V[(c + 1) * 3 + k] = s * (d[x] * d[12 + y] - d[y] * d[12 + x] + d[9 + x] * d[3 + y] - d[9 + y] * d[3 + x]) / 2;
        V[(c + 2) * 3 + k] = s * (d[9 + x] * d[12 + y] - d[9 + y] * d[12 + x]);
      }
      for (let k = 0; k < 3; k++, c++) {
        const len = norm3(V, c * 3);
        if (!(len > slack)) return false;
        for (let q = 0; q < 3; q++) V[c * 3 + q] /= len;
        target = Math.max(target, slack / len);
      }
    }
    return separatingDirection(V, c, target, this.n, null) > target * (1 + 1e-9);
  }

  // --- one instant ----------------------------------------------------------

  /**
   * Exact state at one instant: 'sep' | 'touch' | 'cross' | 'near' (below floor or in
   * band) | 'degenerate'. `cert`: a non-crossing certificate that covers the instant.
   */
  at(u, cert = null) {
    let r = this.instants.get(u);
    if (r) return r;
    r = { s: 'near', mask: -1, feature: -1, touch: null };
    this.instants.set(u, r);
    if (this.clearOver(u, u)) { r.s = 'sep'; return r; }
    if (this.band > 0) {
      if (this.adjacency < 2 && this.widerThanBand(u) && !this.degenerateAt(u) && -this.gapAt(u).gap > this.band + this.floor) r.s = 'cross';
      return r;
    }
    if (this.degenerateAt(u)) { r.s = 'degenerate'; return r; }
    if (this.adjacency < 2 && !cert) { // inside a non-crossing certificate there is nothing to find
      if (this.maskAt(u) === 0) { if (-this.gapAt(u).gap > this.floor) r.s = 'cross'; return r; }
    }
    for (const f of this.features) {
      const D = FEATURE_DET[f];
      if (this.kernel.tripleAt(D[0], D[1], D[2], D[3], D[4], D[5], u) === 0 && this.sides(f, u, u) >= 0) { r.s = 'touch'; r.feature = f; break; }
    }
    return r;
  }

  /** Bit 2k: axis k weakly separates with A on its positive side. Bit 2k+1: on its negative side. */
  maskAt(u) {
    const r = this.instants.get(u);
    if (r && r.mask >= 0) return r.mask;
    let mask = 0;
    for (let k = 0; k < 11; k++) {
      let lo = 1, hi = -1;
      for (const v of AXIS_VALUES[k]) {
        const s = this.kernel.tripleAt(v[0], v[1], v[2], v[3], v[4], v[5], u);
        if (s < lo) lo = s;
        if (s > hi) hi = s;
        if (lo < 0 && hi > 0) break;
      }
      if (lo === 0 && hi === 0) { if (k < 2) mask |= 3 << (2 * k); continue; } // coplanar, or a vanishing cross product
      if (lo >= 0) mask |= 1 << (2 * k);
      if (hi <= 0) mask |= 2 << (2 * k);
    }
    if (r) r.mask = mask;
    return mask;
  }

  // Overlap deeper than the band is impossible when a triangle is smaller than twice the band.
  widerThanBand(u) {
    const { kernel } = this;
    return [0, 3].every((o) => [0, 1, 2].some((k) => { kernel.diff(o + k, NEXT[o + k], u, 0); return norm3(kernel.d, 0) > 2 * this.band; }));
  }

  degenerateAt(u) {
    const { kernel } = this;
    for (const o of [0, 3]) { const n = kernel.crossAt(o, o + 1, o, o + 2, u); if (n[0] === 0 && n[1] === 0 && n[2] === 0) return true; }
    return false;
  }

  /** Largest gap over the candidate axes. Negative values are the overlap depth. */
  gapAt(u) {
    const { kernel } = this;
    const P = [0, 1, 2, 3, 4, 5].map((k) => { kernel.diff(0, k, u, 0); return [kernel.d[0], kernel.d[1], kernel.d[2]]; });
    let out = { gap: -Infinity, axis: 0, a: 0, b: 3 };
    for (let k = 0; k < 11; k++) {
      const v = AXIS_VALUES[k][0];
      const n = kernel.crossAt(v[0], v[1], v[2], v[3], u);
      const len = Math.hypot(n[0], n[1], n[2]);
      if (len === 0) continue;
      const h = P.map((p) => (n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) / len);
      const extreme = (o, sign) => [0, 1, 2].reduce((best, q) => (sign * h[o + q] > sign * h[best] ? o + q : best), o);
      const aLow = extreme(0, -1), aHigh = extreme(0, 1), bLow = extreme(3, -1), bHigh = extreme(3, 1);
      if (h[aLow] - h[bHigh] > out.gap) out = { gap: h[aLow] - h[bHigh], axis: k, a: aLow, b: bHigh };
      if (h[bLow] - h[aHigh] > out.gap) out = { gap: h[bLow] - h[aHigh], axis: k, a: aHigh, b: bLow };
    }
    return out;
  }

  // --- features ---------------------------------------------------------------

  /**
   * In-plane part of a contact feature on [a,b], seen along the fixed mid-time normal:
   * 1 strictly inside, 0 inside or on the boundary, -1 not certified. The projected
   * area must stay positive, so the projection is one-to-one on the feature's plane.
   */
  sides(f, a, b) {
    const { kernel } = this;
    const mid = (a + b) / 2;
    let worst = 1;
    const need = (i1, j1, i2, j2, w, sign, strict) => {
      kernel.pairOver(i1, j1, i2, j2, w, a, b);
      const lo = sign > 0 ? kernel.lo : -kernel.hi;
      if (lo < 0 || (strict && lo === 0)) return false;
      if (this.band > 0) {
        // Moving each difference by up to `band` must not change the sign.
        const { d } = kernel;
        const L = Math.max(norm3(d, 0), norm3(d, 9)) + Math.max(norm3(d, 3), norm3(d, 12));
        const value = sign > 0 ? kernel.min : -kernel.max;
        if (!(value > Math.hypot(w[0], w[1], w[2]) * this.band * (L + this.band) * (1 + 1e-9))) return false;
      }
      if (lo < worst) worst = lo;
      return true;
    };
    if (f === 15) {
      const w = kernel.crossAt(0, 1, 0, 2, mid);
      return need(0, 1, 0, 2, w, 1, true) && need(0, 1, 0, 5, w, 1, true) ? worst : -1;
    }
    if (f < 6) {
      const o = f < 3 ? 3 : 0;
      const w = kernel.crossAt(o, o + 1, o, o + 2, mid);
      if (!need(o, o + 1, o, o + 2, w, 1, true)) return -1;
      if (!need(o, o + 1, o, f, w, 1, false) || !need(o + 2, o, o + 2, f, w, 1, false)) return -1;
      if (this.adjacency === 0 && !need(o + 1, o + 2, o + 1, f, w, 1, false)) return -1;
      return worst;
    }
    const p = Math.floor((f - 6) / 3), q = 3 + ((f - 6) % 3), p1 = NEXT[p], q1 = NEXT[q];
    const w = kernel.crossAt(p, p1, q, q1, mid);
    return need(p, p1, p, q, w, -1, true) && need(p, p1, p, q1, w, 1, true)
      && need(q, q1, q, p, w, 1, true) && need(q, q1, q, p1, w, -1, true) ? worst : -1;
  }

  /** One feature that is in contact at an end stays in contact on all of [a,b]. */
  sustainedContact(a, b, ...features) {
    for (const f of features) {
      if (f < 0) continue;
      this.kernel.tripleOver(...FEATURE_DET[f], a, b);
      if (this.kernel.lo === 0 && this.kernel.hi === 0 && this.sides(f, a, b) >= 0) return true;
    }
    return false;
  }

  /**
   * Estimate when feature f, in contact at `on`, loses contact on the way to `off`.
   * A good guess lets the event be bracketed in a few steps instead of twenty. It is
   * only used to choose split times, so rounding here cannot affect a certificate.
   */
  guessChange(f, on, off) {
    const { kernel } = this;
    kernel.tripleOver(...FEATURE_DET[f], on, off);
    if (kernel.lo !== 0 || kernel.hi !== 0) return on; // it lifts off at once
    let first = 1;
    const root = (i1, j1, i2, j2, w, inside) => { // first zero of a side function, as a fraction of the way
      kernel.pairOver(i1, j1, i2, j2, w, on, off);
      const [p, q, r] = kernel.q, A = p - 2 * q + r, B = q - p, D = B * B - A * p;
      if (Math.abs(p) <= 1e-12 * Math.abs(q)) { if (q * inside < 0) first = 0; return; } // leaves the boundary at once
      if (D < 0) return;
      const h = -(B + (B < 0 ? -1 : 1) * Math.sqrt(D));
      for (const x of [h / A, p / h]) if (x > 0 && x < first) first = x;
    };
    if (f < 6) {
      const o = f < 3 ? 3 : 0, w = kernel.crossAt(o, o + 1, o, o + 2, on);
      for (let k = o; k < o + 3; k++) root(k, NEXT[k], k, f, w, 1);
    } else if (f < 15) {
      const [p, p1, q, q1] = FEATURE_DET[f], w = kernel.crossAt(p, p1, q, q1, on);
      root(p, p1, p, q, w, -1); root(p, p1, p, q1, w, 1); root(q, q1, q, p, w, 1); root(q, q1, q, p1, w, -1);
    }
    return on + first * (off - on);
  }

  /** An edge of one triangle strictly pierces the other face on all of [a,b]. */
  sustainedCrossing(a, b) {
    const { kernel } = this;
    const over = (...x) => { kernel.tripleOver(...x, a, b); return kernel.lo > 0 ? 1 : kernel.hi < 0 ? -1 : 0; };
    for (const [e, f] of [[0, 3], [3, 0]]) for (let k = 0; k < 3; k++) {
      const p = e + k, q = NEXT[p];
      const s = over(f, f + 1, f, f + 2, f, p);
      if (s === 0 || over(f, f + 1, f, f + 2, f, q) !== -s) continue;
      const r = over(p, q, p, f, p, f + 1);
      if (r !== 0 && over(p, q, p, f + 1, p, f + 2) === r && over(p, q, p, f + 2, p, f) === r) return true;
    }
    return false;
  }

  /** Certified pass-through between the two instants a and b. Returns a feature, 'sheet' or null. */
  passThrough(a, b) {
    const { kernel } = this;
    for (const f of this.features) {
      const D = FEATURE_DET[f];
      if (kernel.tripleAt(...D, a) * kernel.tripleAt(...D, b) < 0 && this.sides(f, a, b) > 0) return f;
    }
    return this.sheetPass(a, b) ? 'sheet' : null;
  }

  // Parallel faces can pass each other without any strictly interior vertex or edge
  // event (equal triangles, for example). Look at one fixed line along w that stays
  // strictly inside both projections: if A is above B on it before and below after,
  // the surfaces met on that line.
  sheetPass(a, b) {
    const { kernel } = this;
    const side = (u) => {
      let lo = 1, hi = -1;
      for (const v of AXIS_VALUES[1]) { const s = kernel.tripleAt(...v, u); lo = Math.min(lo, s); hi = Math.max(hi, s); }
      return lo >= 0 && hi > 0 ? 1 : hi <= 0 && lo < 0 ? -1 : 0;
    };
    if (side(a) * side(b) >= 0) return false;
    const mid = (a + b) / 2;
    const w = kernel.crossAt(3, 4, 3, 5, mid);
    const c = overlapCentre([0, 1, 2].map((k) => kernel.point(k, mid)), [3, 4, 5].map((k) => kernel.point(k, mid)), w);
    if (!c) return false;
    const saved = kernel.count;
    kernel.loadFixed(6, c);
    let ok = true;
    for (const o of [0, 3]) {
      kernel.pairOver(o, o + 1, o, o + 2, w, a, b);
      const s = kernel.lo > 0 ? 1 : kernel.hi < 0 ? -1 : 0;
      if (s === 0) { ok = false; break; }
      for (let k = o; k < o + 3 && ok; k++) {
        kernel.pairOver(k, NEXT[k], k, 6, w, a, b);
        if (!((s > 0 ? kernel.lo : -kernel.hi) > 0)) ok = false;
        const { d } = kernel;
        const L = norm3(d, 0) + norm3(d, 9) + norm3(d, 3) + norm3(d, 12);
        if (this.band > 0 && !((s > 0 ? kernel.min : -kernel.max) > Math.hypot(...w) * this.band * (L + this.band))) ok = false;
      }
      if (!ok) break;
    }
    kernel.reset(saved);
    return ok;
  }

  // --- weak separation ----------------------------------------------------------

  /** Find a non-crossing certificate for [a,b]: { n } | { axis, side } | { fold } | null. */
  weakOver(a, b) {
    const { kernel } = this;
    if (this.adjacency === 2) {
      // Folding shut without passing through: the dihedral sign never changes.
      kernel.tripleOver(...FEATURE_DET[15], a, b);
      return kernel.lo >= 0 || kernel.hi <= 0 ? { fold: true } : null;
    }
    for (const n of this.directions) {
      let lo = 1, hi = -1;
      scan: for (let i = 0; i < 3; i++) for (let j = 3; j < 6; j++) for (let e = 0; e < 2; e++) {
        const s = kernel.linearAt(n, j, i, e ? b : a);
        if (s < lo) lo = s;
        if (s > hi) hi = s;
        if (lo < 0 && hi > 0) break scan;
      }
      if (lo >= 0) return { n };
      if (hi <= 0) return { n: [-n[0], -n[1], -n[2]] };
    }
    const mask = this.maskAt(a) & this.maskAt(b);
    for (let k = 0; k < 11; k++) for (let q = 0; q < 2; q++) {
      if (!(mask & (1 << (2 * k + q)))) continue;
      const side = q ? -1 : 1;
      if (AXIS_VALUES[k].every((v) => { kernel.tripleOver(...v, a, b); return side > 0 ? kernel.lo >= 0 : kernel.hi <= 0; }) && this.axisNonZero(k, a, b)) return { axis: k, side };
    }
    return this.freeDirection(a, b);
  }

  // Parts that meet in a common vertex position can be weakly separated by a whole cone of
  // directions, none of which has to be a candidate axis. Leave out the vertex pairs that
  // coincide exactly and search one for the rest.
  freeDirection(a, b) {
    const { kernel, scaled: W, n } = this;
    let c = 0;
    for (let i = 0; i < 3; i++) for (let j = 3; j < 6; j++) for (const u of [a, b]) {
      kernel.diff(j, i, u, 0);
      const { d } = kernel;
      const len = norm3(d, 0);
      if (len === 0) continue; // a true coincidence, or caught by the exact check below
      for (let k = 0; k < 3; k++) W[c * 3 + k] = d[k] / len;
      c++;
    }
    if (c === 18 || c === 0 || !(separatingDirection(W, c, 0, n, null) > 0)) return null;
    for (let i = 0; i < 3; i++) for (let j = 3; j < 6; j++) if (kernel.linearAt(n, j, i, a) < 0 || kernel.linearAt(n, j, i, b) < 0) return null;
    return { n: [n[0], n[1], n[2]] };
  }

  axisNonZero(k, a, b) {
    const v = AXIS_VALUES[k][0];
    const w = this.kernel.crossAt(v[0], v[1], v[2], v[3], (a + b) / 2);
    this.kernel.pairOver(v[0], v[1], v[2], v[3], w, a, b);
    return this.kernel.lo > 0;
  }

  /** Vertices that stay in the separating plane on all of [a,b], as bit masks. */
  supports(cert, a, b) {
    const { kernel } = this;
    let A = 0, B = 0;
    if (cert.n) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        if (kernel.linearAt(cert.n, j + 3, i, a) === 0 && kernel.linearAt(cert.n, j + 3, i, b) === 0) { A |= 1 << i; B |= 1 << j; }
      }
      return [A, B];
    }
    const zero = AXIS_VALUES[cert.axis].map((v) => { kernel.tripleOver(...v, a, b); return kernel.lo === 0 && kernel.hi === 0; });
    if (cert.axis < 2) {
      const mask = zero.reduce((m, z, k) => (z ? m | (1 << k) : m), 0);
      if (mask === 0) return [0, 0];
      return cert.axis === 0 ? [7, mask] : [mask, 7];
    }
    if (!zero[0]) return [0, 0];
    const p = Math.floor((cert.axis - 2) / 3), q = (cert.axis - 2) % 3;
    return [zero[1] ? 7 : 7 & ~(1 << OPPOSITE[p]), zero[2] ? 7 : 7 & ~(1 << (OPPOSITE[q + 3] - 3))];
  }

  /** Mid-time direction of a certificate, pointing from B towards A. */
  certDirection(cert, u) {
    if (cert.n) return cert.n;
    const v = AXIS_VALUES[cert.axis][0];
    return this.kernel.crossAt(v[0], v[1], v[2], v[3], u).map((x) => x * cert.side);
  }

  /**
   * True when a line along a face edge weakly separates the coplanar points Z from the
   * triangle `o` (0: A, 3: B) on [a,b]. For a === b this decides exactly whether Z
   * stays out of the triangle's interior.
   */
  apartInPlane(Z, o, w, a, b) {
    const { kernel } = this;
    kernel.pairOver(o, o + 1, o, o + 2, w, a, b);
    const s = kernel.lo > 0 ? 1 : kernel.hi < 0 ? -1 : 0;
    if (s === 0) return false;
    const outside = (p, q, pts, sign) => pts.every((z) => {
      if (z === p || z === q) return true;
      kernel.pairOver(p, q, p, z, w, a, b);
      return sign > 0 ? kernel.hi <= 0 : kernel.lo >= 0;
    });
    const F = [o, o + 1, o + 2];
    for (const p of F) if (outside(p, NEXT[p], Z, s)) return true;
    if (Z.length === 2) return outside(Z[0], Z[1], F, 1) || outside(Z[0], Z[1], F, -1);
    if (Z.length === 3) {
      kernel.pairOver(Z[0], Z[1], Z[0], Z[2], w, a, b);
      const t = kernel.lo > 0 ? 1 : kernel.hi < 0 ? -1 : 0;
      if (t !== 0) for (const p of Z) if (outside(p, NEXT[p], F, t)) return true;
    }
    return false;
  }

  // --- meaning of a contact -------------------------------------------------------

  planeSigns(o, u) { // signs of the other triangle's vertices against the plane of triangle o
    const other = o === 0 ? [3, 4, 5] : [0, 1, 2];
    return other.map((k) => this.kernel.tripleAt(o, o + 1, o, o + 2, o, k, u));
  }

  /** Classify an exact touch at one instant by the pair rules of the contract. */
  touchAt(u) {
    const r = this.at(u);
    if (r.touch) return r.touch;
    const { kernel } = this;
    let area = false, back = false, interior = false;
    for (const o of [0, 3]) {
      const s = this.planeSigns(o, u);
      const lo = Math.min(...s), hi = Math.max(...s);
      if (lo < 0 && hi > 0) continue;
      const Z = s.map((x, k) => (x === 0 ? k + 3 - o : -1)).filter((k) => k >= 0);
      if (Z.length === 0 || this.apartInPlane(Z, o, kernel.crossAt(o, o + 1, o, o + 2, u), u, u)) continue;
      interior = true;
      if (Z.length === 3) area = true;
      else if (lo < 0) back = true; // the other triangle touches this face from inside the material
    }
    const { allowed, hinge } = this.rule(this.i, this.j);
    let state = 'allowed-contact', code = area ? 'contact' : interior ? 'line-or-point-contact' : 'edge-or-point-touch';
    if (area) {
      kernel.pairOver(3, 4, 3, 5, kernel.crossAt(0, 1, 0, 2, u), u, u);
      if (this.adjacency > 0 && !hinge) { state = 'invalid-coincidence'; code = 'adjacent-inversion'; }
      else if (kernel.lo > 0) { state = 'invalid-coincidence'; code = 'duplicate-same-orientation'; }
      else if (this.adjacency === 0 && !allowed) { state = 'invalid-coincidence'; code = 'forbidden-pair'; }
    } else if (this.adjacency > 0) {
      if (back) { state = 'invalid-coincidence'; code = 'adjacent-inversion'; }
      else if (!allowed) state = 'neutral'; // neighbours without common area are not a contact
    } else if (!allowed) { state = 'invalid-coincidence'; code = 'forbidden-pair'; }
    else if (back) { state = 'invalid-coincidence'; code = 'normal-not-opposing'; }
    return (r.touch = { state, code, area });
  }

  /** After (or before) face-to-face contact at another instant, is one part behind the other's face? */
  behindAt(u) {
    return [0, 3].some((o) => { const s = this.planeSigns(o, u); return Math.max(...s) <= 0 && Math.min(...s) < 0; });
  }

  /**
   * Face-to-face contact at u leaves only the common normal as separating direction, so
   * the certificate tells on which side A lies. From the front, A can get behind the
   * plane of B only by sliding off the face first, which is no crossing.
   */
  fromBehind(cert, u) {
    if (cert.fold) return true;
    const d = this.certDirection(cert, u), n = this.kernel.crossAt(3, 4, 3, 5, u);
    return d[0] * n[0] + d[1] * n[1] + d[2] * n[2] < 0;
  }

  /** Conditions beyond the pair's own weak separation for contact that lasts on [a,b]. */
  checkContact(cert, a, b) {
    if (cert.fold) return null;
    const { kernel } = this;
    const [maskA, maskB] = this.supports(cert, a, b);
    if (!maskA || !maskB) return null;
    const mid = (a + b) / 2;
    const w = this.certDirection(cert, mid);
    const ZA = members(maskA, 0), ZB = members(maskB, 3);
    const facing = (o) => { kernel.pairOver(o, o + 1, o, o + 2, w, a, b); return kernel.lo > 0 ? 1 : kernel.hi < 0 ? -1 : 0; };
    const ambiguous = { state: 'unresolved', code: 'orientation-ambiguous' };
    if (maskA === 7 && maskB === 7) {
      const s = facing(0) * facing(3);
      if (s < 0) return null; // opposing faces in one plane
      if (this.adjacency > 0 || this.apartInPlane(ZA, 3, w, a, b)) return this.checkEdges(cert, ZA, ZB, w, a, b);
      return ambiguous;
    }
    // A face resting in the contact plane must look towards the other part, unless the
    // other part provably never reaches the face's interior.
    if (maskB === 7 && facing(3) <= 0 && !this.apartInPlane(ZA, 3, w, a, b)) return ambiguous;
    if (maskA === 7 && facing(0) >= 0 && !this.apartInPlane(ZB, 0, w, a, b)) return ambiguous;
    return this.checkEdges(cert, ZA, ZB, w, a, b);
  }

  // Two surfaces can cross exactly along coincident edges while every single triangle
  // pair only touches. So for edges that stay on one line, look at all faces around them.
  checkEdges(cert, ZA, ZB, w, a, b) {
    const { kernel } = this;
    const mid = (a + b) / 2;
    const zero = (i1, j1, i2, j2) => { kernel.pairOver(i1, j1, i2, j2, w, a, b); return kernel.lo === 0 && kernel.hi === 0; };
    for (const p of ZA) for (const q of ZB) {
      const p1 = NEXT[p], q1 = NEXT[q];
      if (!ZA.includes(p1) || !ZB.includes(q1)) continue;
      if (!zero(p, p1, p, q) || !zero(p, p1, p, q1)) continue;
      const overlaps = (u) => {
        kernel.diff(p, p1, u, 0);
        const e = [kernel.d[0], kernel.d[1], kernel.d[2]];
        const [lo, hi] = kernel.linearAt(e, q, q1, u) > 0 ? [q, q1] : [q1, q];
        return kernel.linearAt(e, lo, p1, u) > 0 && kernel.linearAt(e, p, hi, u) > 0;
      };
      if (![a, mid, b].some(overlaps)) continue;
      const bad = this.checkEdgeStar(cert, p, p1, q, q1, a, b);
      if (bad) return bad;
    }
    return null;
  }

  checkEdgeStar(cert, p, p1, q, q1, a, b) {
    const { kernel, vertices, indices } = this;
    const saved = kernel.count;
    let slot = 8, consistent = true;
    const star = (v, w, own) => this.edgeTriangles(vertices[v], vertices[w]).map((t) => {
      if (t === own) return OPPOSITE[v];
      const T = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
      const k = T.findIndex((x) => x !== vertices[v] && x !== vertices[w]);
      if (k < 0 || slot > 30 || T[(k + 1) % 3] !== vertices[w]) consistent = false;
      if (k < 0 || slot > 30) return OPPOSITE[v];
      kernel.load(slot, this.positions0, this.positions1, T[k]);
      return slot++;
    });
    const SA = star(p, p1, this.i), SB = star(q, q1, this.j);
    try {
      if (SA.length < 2 || SB.length < 2) return null; // a surface that ends here does not cross here
      const sideOver = (x) => {
        if (cert.n) return Math.min(kernel.linearAt(cert.n, q, x, a), kernel.linearAt(cert.n, q, x, b));
        const v = AXIS_VALUES[cert.axis][0];
        kernel.tripleOver(v[0], v[1], v[2], v[3], q, x, a, b);
        return cert.side > 0 ? kernel.lo : -kernel.hi;
      };
      const sideUnder = (x) => {
        if (cert.n) return Math.max(kernel.linearAt(cert.n, q, x, a), kernel.linearAt(cert.n, q, x, b));
        const v = AXIS_VALUES[cert.axis][0];
        kernel.tripleOver(v[0], v[1], v[2], v[3], q, x, a, b);
        return cert.side > 0 ? kernel.hi : -kernel.lo;
      };
      if (SA.every((x) => sideOver(x) >= 0) && SB.every((x) => sideUnder(x) <= 0)) return null;
      if (!consistent || SA.length !== 2 || SB.length !== 2) return { state: 'unresolved', code: 'edge-order' };
      const wedge = (v, v1, S, own) => {
        const f1 = S[0] === own ? S[0] : S[1], f2 = S[0] === own ? S[1] : S[0];
        const front = (y, s, t) => { // y against the outward planes of both faces
          kernel.tripleOver(v, v1, v, f1, v, y, s, t); const g = [kernel.lo, kernel.hi];
          kernel.tripleOver(v1, v, v1, f2, v1, y, s, t); return [...g, kernel.lo, kernel.hi];
        };
        const c = front(f2, a, b);
        const convex = c[1] <= 0, reflex = c[0] >= 0;
        if (!convex && !reflex) return null;
        return {
          outside: (y) => { const g = front(y, a, b); return convex ? g[0] >= 0 || g[2] >= 0 : g[0] >= 0 && g[2] >= 0; },
          at: (y, u) => { const g = front(y, u, u); const s = convex ? Math.max(g[0], g[2]) : Math.min(g[0], g[2]); return s; },
        };
      };
      const WB = wedge(q, q1, SB, OPPOSITE[q]), WA = wedge(p, p1, SA, OPPOSITE[p]);
      if (WB && SA.every(WB.outside)) return null;
      if (WA && SB.every(WA.outside)) return null;
      if (WB) {
        const s = SA.map((y) => WB.at(y, (a + b) / 2));
        if (s[0] * s[1] < 0) return { state: 'crossing', code: 'edge-interleaved', certified: (a + b) / 2 };
        if (s[0] < 0 && s[1] < 0) return { state: 'invalid-coincidence', code: 'normal-not-opposing', certified: (a + b) / 2 };
      }
      return { state: 'unresolved', code: 'edge-order' };
    } finally { kernel.reset(saved); }
  }

  // --- subdivision ---------------------------------------------------------------

  push(kind, a, b, extra = {}) { this.pieces.push({ kind, a, b, cert: null, times: [], ...extra }); }

  refine(a, b, cert) {
    const A = this.at(a, cert), B = this.at(b, cert);
    const width = b - a, mid = splitTime(a, b);
    if (A.s === 'sep' && B.s === 'sep' && (this.clearOver(a, b) || (width < 2 ** -5 && this.band === 0 && this.adjacency < 2 && this.separatedByMovingAxis(a, b)))) return this.push('clear', a, b);
    if (--this.budget < 0) return this.push('open', a, b, { cert, code: 'subdivision-budget' });
    const crossing = A.s === 'cross' || B.s === 'cross';
    const degenerate = A.s === 'degenerate' || B.s === 'degenerate';
    if (!cert && this.band === 0 && !crossing && !degenerate) cert = this.weakOver(a, b);

    if (A.s === 'cross' && B.s === 'cross' && (width <= COARSE || (this.band === 0 && this.sustainedCrossing(a, b)))) return this.push('cross', a, b, { times: [a, b] });
    if (A.s === 'touch' && B.s === 'touch' && cert && (width <= COARSE || this.sustainedContact(a, b, A.feature, B.feature))) return this.push('contact', a, b, { cert, times: [a, b] });
    const vague = (r) => r.s === 'near' || r.s === 'degenerate';
    if (vague(A) && vague(B) && vague(this.at(mid, cert))) return this.push('open', a, b, { cert, code: degenerate ? 'degenerate-triangle' : null });

    const eventful = A.s !== 'sep' || B.s !== 'sep';
    // Once the piece is as short as an event bracket, a certified pass-through settles it.
    if (!eventful && !cert && this.band === 0 && width <= EVENT_WIDTH && width > EVENT_WIDTH / 2 && this.passThrough(a, b) !== null) return this.push('open', a, b);
    // With a non-crossing certificate in hand only the contact time is open, so the
    // search between separated ends need not go as deep.
    if (width <= (this.band > 0 ? BAND_WIDTH : eventful ? EVENT_WIDTH : cert ? TOUCH_WIDTH : SEARCH_WIDTH)) {
      if (crossing) return this.push('cross', a, b, { times: [a, b].filter((u) => this.at(u).s === 'cross') });
      const times = [a, b].filter((u) => this.at(u).s === 'touch');
      if (times.length && cert) return this.push('contact', a, b, { cert, times });
      return this.push('open', a, b, { cert, times, code: times.length ? 'uncertified-contact' : degenerate ? 'degenerate-triangle' : null });
    }
    if (!cert && width > EVENT_WIDTH && this.at(mid).s === 'touch') {
      // Contact exactly at the split time. Two certificates that only meet there would
      // not show that the parts did not pass through each other, so take a small piece
      // around the instant and certify it as a whole.
      const h = EVENT_WIDTH / 4;
      this.refine(a, mid - h, null);
      const across = this.weakOver(mid - h, mid + h);
      this.push(across ? 'contact' : 'open', mid - h, mid + h, { cert: across, times: [mid], code: 'uncertified-contact' });
      this.refine(mid + h, b, null);
      return undefined;
    }
    if (cert && !cert.fold && width > 8 * EVENT_WIDTH && this.guesses > 0 && (A.s === 'touch') !== (B.s === 'touch')) {
      this.guesses--; // contact may be handed on between features; then plain halving takes over
      const g = A.s === 'touch' ? this.guessChange(A.feature, a, b) : this.guessChange(B.feature, b, a);
      const grid = EVENT_WIDTH / 8, at = Math.round(g / grid) * grid;
      const lo = Math.max(a, at - 2 * grid), hi = Math.min(b, at + 2 * grid);
      if (lo > a) this.refine(a, lo, cert);
      this.refine(lo, hi, cert);
      if (hi < b) this.refine(hi, b, cert);
      return undefined;
    }
    this.refine(a, mid, cert);
    this.refine(mid, b, cert);
    return undefined;
  }

  // --- from pieces to segments -----------------------------------------------------

  assemble() {
    const pieces = this.pieces;
    // A run of uncertified pieces between two separated instants may be a certified pass-through.
    const segments = [];
    for (let k = 0; k < pieces.length; k++) {
      const p = pieces[k];
      if (p.kind === 'clear') continue;
      if (p.kind === 'open') {
        let e = k;
        while (e + 1 < pieces.length && pieces[e + 1].kind === 'open') e++;
        const a = p.a, b = pieces[e].b;
        if (this.at(a).s === 'sep' && this.at(b).s === 'sep') {
          const f = this.passThrough(a, b);
          if (f !== null) { segments.push(this.crossSegment(a, b, b, a, f)); k = e; continue; }
        }
      }
      const s = this.segmentOf(p);
      if (s) segments.push(s);
    }
    if (segments.length === 0) return null;
    absorbSlivers(segments, this.rule(this.i, this.j), this.adjacency);
    const merged = [];
    for (const s of segments) {
      const last = merged[merged.length - 1];
      if (last && last.b === s.a && last.state === s.state && last.code === s.code) {
        last.b = s.b;
        if (s.first !== null) { last.first ??= s.first; last.last = s.last; }
        last.feature ??= s.feature;
      } else merged.push(s);
    }
    return { segments: merged, events: this.events(merged), vertices: this.vertices.slice() };
  }

  crossSegment(a, b, first, last, feature = null) {
    const fold = this.adjacency === 2;
    return { a, b, state: fold ? 'invalid-coincidence' : 'crossing', code: fold ? 'adjacent-inversion' : feature !== null ? 'pass-through' : 'transversal', first, last, feature: typeof feature === 'number' ? feature : null };
  }

  segmentOf(p) {
    if (p.kind === 'cross') return this.crossSegment(p.a, p.b, p.times[0], p.times[p.times.length - 1]);
    const base = { a: p.a, b: p.b, first: p.times[0] ?? null, last: p.times[p.times.length - 1] ?? null, feature: p.times.length ? this.at(p.times[0]).feature : null };
    if (p.kind === 'open') {
      const nonCrossing = !!p.cert && !p.times.length;
      const { allowed } = this.rule(this.i, this.j);
      if (nonCrossing && allowed && p.cert.n && !p.code) {
        // Both parts lie exactly in the common plane and provably do not cross. Only
        // whether their outlines touch within that plane is below the floor, which does
        // not matter for an allowed pair. A gap across the plane stays unresolved.
        const [ZA, ZB] = this.supports(p.cert, p.a, p.b);
        if (ZA && ZB && !this.checkContact(p.cert, p.a, p.b)) return { ...base, state: 'allowed-contact', code: 'possible-edge-touch' };
      }
      return { ...base, first: null, last: null, state: 'unresolved', code: p.code ?? (this.band > 0 ? this.bandCode : !nonCrossing ? ([p.a, p.b].some((u) => this.at(u).s === 'near') ? 'below-floor' : 'not-certified') : p.b - p.a > NARROW ? 'below-floor' : 'possible-contact'), nonCrossing };
    }
    let worst = { state: 'neutral', code: null };
    const take = (c) => { if (c && FAULT_RANK[c.state] > FAULT_RANK[worst.state]) worst = c; };
    for (const u of p.times) take(this.touchAt(u));
    if (worst.state === 'allowed-contact' && p.times.some((u) => this.touchAt(u).area && this.fromBehind(p.cert, u)) && [p.a, (p.a + p.b) / 2, p.b].some((u) => this.behindAt(u))) take({ state: 'crossing', code: 'coplanar-side-flip' });
    if (FAULT_RANK[worst.state] < 3) {
      const c = this.checkContact(p.cert, p.a, p.b);
      take(c);
      if (c === worst && c.certified !== undefined) return { ...base, state: c.state, code: c.code, first: c.certified, last: c.certified };
    }
    if (worst.state === 'neutral') return null;
    return { ...base, state: worst.state, code: worst.code };
  }

  /** Onset and release of certified contacts and crossings. */
  events(segments) {
    const out = [];
    segments.forEach((s, k) => {
      if (s.state === 'unresolved' || s.first === null) return;
      const before = segments[k - 1], after = segments[k + 1];
      const prev = before && before.b === s.a ? before.state : 'clear';
      const next = after && after.a === s.b ? after.state : 'clear';
      if (s.a > 0 && prev !== 'unresolved' && prev !== s.state) out.push(this.event('onset', s.a, s.first, s, s.a));
      if (s.b < 1 && next !== 'unresolved' && next !== s.state) out.push(this.event('release', s.last, s.b, s, s.b));
    });
    return out;
  }

  // Name the touching features: from the exact contact when there is one, otherwise from
  // the axis with the largest gap just outside the event.
  event(type, lo, hi, s, outside) {
    let slots;
    const f = s.feature;
    if (f === null || f < 0) {
      const g = this.gapAt(outside);
      if (g.axis === 0) slots = [g.b, 0, 1, 2];
      else if (g.axis === 1) slots = [g.a, 3, 4, 5];
      else { const p = Math.floor((g.axis - 2) / 3), q = 3 + ((g.axis - 2) % 3); slots = [p, NEXT[p], q, NEXT[q]]; }
      if (this.adjacency === 2) slots = [5, 0, 1, 2];
    } else if (f < 3) slots = [f, 3, 4, 5];
    else if (f < 6) slots = [f, 0, 1, 2];
    else if (f === 15) slots = [5, 0, 1, 2];
    else { const p = Math.floor((f - 6) / 3), q = 3 + ((f - 6) % 3); slots = [p, NEXT[p], q, NEXT[q]]; }
    const edge = slots[0] < 3 && slots[1] < 3;
    return { type, lo, hi, kind: edge ? 'edge-edge' : 'vertex-face', triangles: [this.i, this.j], vertices: slots.map((k) => this.vertices[k]), state: s.state, code: s.code };
  }

  /** A point of the segment for display: the touching vertex or the middle of the closest edges. */
  witness(s, vertices) {
    const { kernel } = this;
    kernel.reset();
    for (let k = 0; k < 6; k++) kernel.load(k, this.positions0, this.positions1, vertices[k]);
    const u = s.first ?? (s.a + s.b) / 2;
    let use = [0, 1, 2, 3, 4, 5];
    if (s.feature !== null && s.feature >= 0 && s.feature < 6) use = [s.feature];
    const p = [0, 0, 0];
    for (const k of use) { const x = kernel.point(k, u); for (let c = 0; c < 3; c++) p[c] += x[c] / use.length; }
    return { triangles: [this.i, this.j], u, point: p, state: s.state, code: s.code };
  }
}

// Short uncertified pieces next to an event belong to that event's bracket. A piece may
// join a contact only if it is itself certified non-crossing; next to a crossing the
// label `crossing` is the conservative one.
function absorbSlivers(segments, { allowed, hinge }, adjacency) {
  // Measured from the certified event itself, so that slivers cannot chain into a long stretch.
  const core = new Map(segments.filter((s) => s.state !== 'unresolved').map((s) => [s, [s.a, s.b]]));
  const joins = (s, n) => n && (n.b === s.a || n.a === s.b) && n.state !== 'unresolved' && s.b - s.a <= NARROW && (n.state === 'crossing' || s.nonCrossing);
  for (let pass = 0; pass < 2; pass++) {
    const order = segments.map((_, k) => (pass ? segments.length - 1 - k : k));
    for (const k of order) {
      const s = segments[k];
      if (s.state !== 'unresolved') continue;
      const near = [segments[k - 1], segments[k + 1]].filter((n) => joins(s, n)).sort((p, q) => FAULT_RANK[q.state] - FAULT_RANK[p.state])[0];
      if (near) { s.state = near.state; s.code = near.code; core.set(s, core.get(near)); }
    }
  }
  for (const s of segments) {
    // A sliver that stands alone: the parts never cross, but whether they touched for an
    // instant is open. That matters only where touching is not allowed.
    if (s.state === 'unresolved' && s.nonCrossing && s.b - s.a <= NARROW && (adjacency > 0 ? allowed || hinge : allowed)) { s.state = 'allowed-contact'; s.code = 'possible-graze'; }
  }
}

/** Centre of the overlap of two triangles seen along w, or null when they do not overlap. */
function overlapCentre(A, B, w) {
  const len = Math.hypot(...w);
  if (!(len > 0)) return null;
  const n = w.map((x) => x / len);
  const k = [0, 1, 2].reduce((m, c) => (Math.abs(n[c]) < Math.abs(n[m]) ? c : m), 0);
  const e = [0, 0, 0]; e[k] = 1;
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const x = cross(n, e); const xl = Math.hypot(...x); for (let c = 0; c < 3; c++) x[c] /= xl;
  const y = cross(n, x);
  const flat = (T) => T.map((p) => { const r = [p[0] - B[0][0], p[1] - B[0][1], p[2] - B[0][2]]; return [dot(r, x), dot(r, y)]; });
  const area = (P) => (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]);
  let P = flat(A);
  const Q = flat(B);
  if (area(Q) < 0) Q.reverse();
  for (let i = 0; i < 3 && P.length; i++) {
    const a = Q[i], b = Q[(i + 1) % 3];
    const h = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const out = [];
    P.forEach((p, m) => {
      const q = P[(m + 1) % P.length], hp = h(p), hq = h(q);
      if (hp >= 0) out.push(p);
      if ((hp > 0 && hq < 0) || (hp < 0 && hq > 0)) { const t = hp / (hp - hq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    });
    P = out;
  }
  if (P.length < 3) return null;
  // Area-weighted fan centroid, so repeated clip vertices do not pull it to the rim.
  let s = 0, cx = 0, cy = 0;
  for (let i = 1; i + 1 < P.length; i++) { const T = [P[0], P[i], P[i + 1]], f = Math.abs(area(T)); s += f; cx += (f * (T[0][0] + T[1][0] + T[2][0])) / 3; cy += (f * (T[0][1] + T[1][1] + T[2][1])) / 3; }
  if (!(s > 0)) return null;
  cx /= s; cy /= s;
  return [0, 1, 2].map((c) => B[0][c] + cx * x[c] + cy * y[c]);
}
